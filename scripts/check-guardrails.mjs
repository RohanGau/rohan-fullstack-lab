#!/usr/bin/env node
// Guardrails that keep agent changes safe as the repo grows. Zero dependencies, runs in well under
// a second, so it sits in pre-commit and in CI (repo-checks.yml). Exit code 1 on any problem.
//  1. Workflows: every `uses:` is pinned to a full commit SHA; every workflow sets `permissions:`.
//  2. Coverage: every `active` app in docs/TRACKER.md is built by a pull-request workflow.
//  3. ADR-0001: no code reads ADMIN_TOKEN or ENABLE_LEGACY_ADMIN_TOKEN; no env template sets them.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trackerApps } from './check-agents.local.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const fail = (file, msg) => errors.push(`${relative(root, file) || file}: ${msg}`);

// 1. Workflows.
const wfDir = join(root, '.github/workflows');
const workflows = readdirSync(wfDir)
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => ({ file: join(wfDir, f), text: readFileSync(join(wfDir, f), 'utf8') }));
for (const { file, text } of workflows) {
  for (const [, ref] of text.matchAll(/^\s*(?:-\s+)?uses:\s*([^\s#]+)/gm)) {
    if (ref.startsWith('./') || ref.startsWith('docker://')) continue;
    if (!/@[0-9a-f]{40}$/.test(ref))
      fail(file, `pin ${ref} to a full commit SHA (add "# vX" after it)`);
  }
  if (!/^permissions:/m.test(text)) fail(file, 'set top-level `permissions:` (least privilege)');
}

// 2. Every active app has a pull-request workflow whose `paths:` filter names it. Unfiltered
// workflows (ci-gate, secret-guard, security-audit) gate or scan; they do not build an app.
const covers = (text, app) => {
  const prBlock =
    text.split(/^\s+pull_request:/m)[1]?.split(/^\s+(?:push|workflow_dispatch|schedule):/m)[0] ??
    '';
  return (
    /^\s+paths:/m.test(prBlock) &&
    (prBlock.includes(`'apps/${app}/**'`) || prBlock.includes(`"apps/${app}/**"`))
  );
};
const tracker = readFileSync(join(root, 'docs/TRACKER.md'), 'utf8');
for (const { app, status } of trackerApps(tracker)) {
  if (status !== 'active') continue;
  if (!workflows.some(({ text }) => covers(text, app)))
    fail(
      'docs/TRACKER.md',
      `active app apps/${app} is not in any pull_request workflow's paths (add a CI job)`
    );
}

// 3. ADR-0001: the static admin token stays removed.
const LEGACY_READ =
  /\b(?:process\.env|env)(?:\.|\[\s*['"`])(?:ADMIN_TOKEN|ENABLE_LEGACY_ADMIN_TOKEN)\b/;
function* sourceFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'build', '.next', '.vercel', '.wrangler'].includes(entry.name))
      continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(p);
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) yield p;
  }
}
for (const app of readdirSync(join(root, 'apps'))) {
  const src = join(root, 'apps', app, 'src');
  if (!existsSync(src)) continue;
  for (const file of sourceFiles(src)) {
    const text = readFileSync(file, 'utf8');
    if (LEGACY_READ.test(text))
      fail(file, 'reads ADMIN_TOKEN / ENABLE_LEGACY_ADMIN_TOKEN; removed by ADR-0001');
  }
}
for (const file of [
  join(root, '.env.example'),
  ...readdirSync(join(root, 'apps')).map((a) => join(root, 'apps', a, '.env.example')),
]) {
  if (!existsSync(file)) continue;
  if (/^\s*(?:ADMIN_TOKEN|ENABLE_LEGACY_ADMIN_TOKEN)\s*=/m.test(readFileSync(file, 'utf8')))
    fail(file, 'defines ADMIN_TOKEN / ENABLE_LEGACY_ADMIN_TOKEN; removed by ADR-0001');
}

// 4. Source files that git ignores never reach CI or a clean checkout (an unanchored `lib/` once hid
//    apps/api/src/lib/circuitBreaker.ts, so the API only compiled on one laptop).
const ignoredSources = execFileSync(
  'git',
  [
    'ls-files',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--',
    'apps/*/src/**',
    'packages/*/src/**',
  ],
  { cwd: root, encoding: 'utf8' }
)
  .split('\n')
  .filter((f) => /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f) && !f.includes('node_modules/'));
for (const f of ignoredSources)
  fail(
    f,
    'source file is git-ignored; fix the .gitignore rule (anchor it, e.g. /lib/) and add the file'
  );

if (errors.length) {
  console.error(`check-guardrails: ${errors.length} problem(s)\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-guardrails: ok (${workflows.length} workflows)`);
