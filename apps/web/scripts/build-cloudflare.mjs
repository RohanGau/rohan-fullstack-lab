// Cloudflare Pages build: `vercel build` with the pinned workspace CLI, then
// `next-on-pages --skip-build` converts .vercel/output into the Pages worker.
//
// next-on-pages finds a local `vercel` by regex-matching `pnpm list --depth=0`.
// pnpm 11+ prints `├── vercel@x`, the match fails and it falls back to
// `pnpm dlx vercel` (latest CLI), whose output next-on-pages (archived) cannot
// read. Remove this script with the OpenNext migration (ADR-0003).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(webDir);

for (const dir of ['.next', '.vercel/output']) {
  fs.rmSync(dir, { recursive: true, force: true });
}

// Placeholder project (as next-on-pages writes) so `vercel build` runs unlinked.
// installCommand '' skips Vercel's install: dependencies are already installed,
// and Vercel CLI 46 cannot parse the pnpm 11+ lockfile, so it would fall back to npm.
fs.mkdirSync('.vercel', { recursive: true });
fs.writeFileSync(
  '.vercel/project.json',
  JSON.stringify({
    projectId: '_',
    orgId: '_',
    settings: { framework: 'nextjs', installCommand: '' },
  })
);

const run = (...args) => execFileSync('pnpm', ['exec', ...args], { stdio: 'inherit' });
run('vercel', 'build');
run('next-on-pages', '--skip-build', '--disableChunksDedup');
