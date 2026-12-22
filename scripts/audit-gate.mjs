#!/usr/bin/env node
// Dependency audit gate (security-audit.yml). Reads the lockfile only, so no install is needed.
//   node scripts/audit-gate.mjs            -> exit 1 on a critical advisory in a production dependency
//   node scripts/audit-gate.mjs --report   -> markdown summary of every advisory, always exit 0
// Advisories reachable only through a `retired` app in docs/TRACKER.md are listed but do not block:
// those apps are not deployed and are scheduled for deletion. One path through any other
// workspace package is enough to block.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trackerApps } from './check-agents.local.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const report = process.argv.includes('--report');
const LEVELS = ['low', 'moderate', 'high', 'critical'];

const retired = trackerApps(readFileSync(join(root, 'docs/TRACKER.md'), 'utf8'))
  .filter((r) => r.status === 'retired')
  .map((r) => `apps__${r.app}`);

const auditArgs = ['audit', '--json', ...(report ? [] : ['--prod'])];
let raw;
try {
  raw = execFileSync('pnpm', auditArgs, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
} catch (err) {
  raw = err.stdout; // pnpm audit exits non-zero whenever it finds anything
}
// Fail closed: a registry or network error must never read as "no advisories".
let parsed;
try {
  parsed = JSON.parse(raw);
} catch {
  console.error(`audit-gate: could not parse \`pnpm ${auditArgs.join(' ')}\` output`);
  process.exit(2);
}
if (parsed?.error || typeof parsed?.advisories !== 'object' || parsed.advisories === null) {
  const reason = parsed?.error?.message ?? parsed?.error?.code ?? 'no advisories object in output';
  console.error(`audit-gate: \`pnpm ${auditArgs.join(' ')}\` did not return an audit: ${reason}`);
  process.exit(2);
}
const advisories = Object.values(parsed.advisories);

const rows = advisories
  .map((a) => {
    const paths = a.findings.flatMap((f) => f.paths);
    const importers = [...new Set(paths.map((p) => p.split('>')[0]))];
    const live = importers.filter((i) => !retired.includes(i));
    return {
      severity: a.severity,
      module: a.module_name,
      ghsa: a.github_advisory_id,
      patched: a.patched_versions,
      importers,
      blocking: a.severity === 'critical' && live.length > 0,
    };
  })
  .sort((x, y) => LEVELS.indexOf(y.severity) - LEVELS.indexOf(x.severity));

const where = (r) => r.importers.map((i) => i.replace('__', '/')).join(', ');
const line = (r) =>
  `| ${r.severity} | \`${r.module}\` | ${r.ghsa} | \`${r.patched}\` | ${where(r)} |`;

if (report) {
  const counts = LEVELS.map((l) => `${l}: ${rows.filter((r) => r.severity === l).length}`);
  const md = [
    '## Dependency audit (all dependencies)',
    '',
    counts.join(' · '),
    '',
    '| Severity | Package | Advisory | Fixed in | Reached from |',
    '| --- | --- | --- | --- | --- |',
    ...rows.filter((r) => ['critical', 'high'].includes(r.severity)).map(line),
    '',
    `Retired apps (non-blocking): ${retired.join(', ') || 'none'}`,
  ].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
  console.log(md);
  process.exit(0);
}

const blocking = rows.filter((r) => r.blocking);
const waived = rows.filter((r) => r.severity === 'critical' && !r.blocking);
for (const r of waived)
  console.log(`waived (retired app only): ${r.module} ${r.ghsa} in ${where(r)}`);
if (blocking.length) {
  console.error('Critical advisories in production dependencies:');
  for (const r of blocking) console.error(`  ${r.module} ${r.ghsa} -> ${r.patched} (${where(r)})`);
  console.error(
    'Upgrade the parent package, or add a pnpm.overrides entry in the root package.json.'
  );
  process.exit(1);
}
console.log(`audit-gate: no critical advisories in production dependencies of live apps.`);
