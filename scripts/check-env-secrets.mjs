#!/usr/bin/env node
// Fails when a tracked env file holds a secret-looking value (docs/SECRETS.md).
// Real secrets belong in the vault; tracked .env.* files may hold public config only.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const SECRET_NAME =
  /(SECRET|TOKEN|PASS(WORD)?|PRIVATE|ACCESS_KEY|API_KEY|MONGODB_URI|DATABASE_URL|CONNECTION_STRING|AUTH)/i;
// Public by design: bundled into the browser build, or an identifier rather than a credential.
const PUBLIC_NAME =
  /^(NEXT_PUBLIC_|VITE_|REACT_APP_)|(SITE_KEY|CLIENT_ID|_DSN|_TTL.*|_ORIGIN|_URL|_HOST)$/i;

const files = execSync('git ls-files', { encoding: 'utf8' })
  .split('\n')
  .filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !/\.example$/.test(f));

const hits = [];
for (const f of files) {
  for (const [i, line] of readFileSync(f, 'utf8').split('\n').entries()) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.+?)\s*$/);
    if (!m) continue;
    const [, name, raw] = m;
    const value = raw.replace(/^['"]|['"]$/g, '');
    if (value && SECRET_NAME.test(name) && !PUBLIC_NAME.test(name))
      hits.push(`${f}:${i + 1} ${name}`);
  }
}

if (hits.length) {
  console.error('check-env-secrets: secret-looking values in tracked env files (names only):');
  for (const h of hits) console.error(`  ${h}`);
  console.error('Move them to the vault and the host/CI secrets. See docs/SECRETS.md.');
  process.exit(1);
}
console.log(`check-env-secrets: ok (${files.length} tracked env file(s) scanned)`);
