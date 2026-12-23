#!/usr/bin/env node
// Fails when the built Worker exceeds the Workers Free plan script limit (3 MiB gzip).
// Run after `opennextjs-cloudflare build`. Uses `wrangler deploy --dry-run`, which bundles
// worker.ts exactly as a deploy would but uploads nothing.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LIMIT_KIB = 3072;
const WARN_KIB = 2816;

const outdir = mkdtempSync(join(tmpdir(), 'web-worker-size-'));
const result = spawnSync('wrangler', ['deploy', '--dry-run', '--outdir', outdir], {
  encoding: 'utf8',
  env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
});
rmSync(outdir, { recursive: true, force: true });

const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
const match = output.match(/Total Upload:\s*([\d.]+)\s*KiB\s*\/\s*gzip:\s*([\d.]+)\s*KiB/);
if (result.status !== 0 || !match) {
  console.error(output);
  console.error(
    'check-worker-size: wrangler dry-run failed or printed no size (run the build first).'
  );
  process.exit(1);
}

const [rawKiB, gzipKiB] = [Number(match[1]), Number(match[2])];
const status = gzipKiB > LIMIT_KIB ? 'FAIL' : gzipKiB > WARN_KIB ? 'WARN' : 'OK';
const line = `Worker size ${status}: ${gzipKiB} KiB gzip (limit ${LIMIT_KIB}, warn ${WARN_KIB}; raw ${rawKiB} KiB)`;
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
if (status === 'WARN')
  console.log('::warning::Worker bundle is close to the 3 MiB free-plan limit');
process.exit(status === 'FAIL' ? 1 : 0);
