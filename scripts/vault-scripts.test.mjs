// Vault helpers against a fake `bw` whose search is as loose as the real one: looking up
// "rohan-api / prod" also returns the stage note, which once sent a production import to stage.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = dirname(fileURLToPath(import.meta.url));
const STAGE_ID = '7ac06bf3-bdb5-4024-98e4-b52600e64da8';
const PROD_ID = '2683c637-a200-44d5-b78d-b52600e705d7';
const STAGE_URI = 'mongodb+srv://rohan-api-stage:stage-pw@cluster0.example.net/';
const PROD_URI = 'mongodb+srv://rohan-api-prod:prod-pw@cluster0.example.net/app';

const dirs = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function fakeVault(items, notes) {
  const dir = mkdtempSync(join(tmpdir(), 'fake-bw-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'items.json'), JSON.stringify(items));
  for (const [id, text] of Object.entries(notes)) writeFileSync(join(dir, `notes-${id}`), text);
  writeFileSync(
    join(dir, 'bw'),
    `#!/bin/sh
case "$1 $2" in
  "list items") cat "${dir}/items.json" ;;
  "get notes") cat "${dir}/notes-$3" ;;
  *) echo "fake bw: $*" >&2; exit 1 ;;
esac
`
  );
  chmodSync(join(dir, 'bw'), 0o755);
  return (file, args, opts = {}) =>
    spawnSync(file, args, {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, BW_SESSION: 'test' },
      ...opts,
    });
}

const item = (id, name) => ({ id, name, revisionDate: '2026-12-01T00:00:00Z' });
const vault = fakeVault([item(STAGE_ID, 'rohan-api / stage'), item(PROD_ID, 'rohan-api / prod')], {
  [STAGE_ID]: `NODE_ENV=production\nMONGODB_URI=${STAGE_URI}\n`,
  [PROD_ID]: `export MONGODB_URI="${PROD_URI}"\n`,
});
const idOf = (run, name) => run(join(scripts, 'bw-item-id.sh'), [name]);
const withEnv = (run, args, opts) =>
  run(process.execPath, [join(scripts, 'with-api-env.mjs'), ...args], opts);
const printUri = ['--', process.execPath, '-e', 'process.stdout.write(process.env.MONGODB_URI)'];

describe('bw-item-id.sh', () => {
  it('picks the exactly named item although the search also returns the stage note', () => {
    const res = idOf(vault, 'rohan-api / prod');
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout.trim(), PROD_ID);
  });

  it('fails and lists the ids when two items share the name', () => {
    const twin = fakeVault(
      [item(STAGE_ID, 'rohan-api / prod'), item(PROD_ID, 'rohan-api / prod')],
      {}
    );
    const res = idOf(twin, 'rohan-api / prod');
    assert.equal(res.status, 1);
    assert.match(res.stderr, /2 Bitwarden items are named exactly/);
    assert.ok(res.stderr.includes(STAGE_ID) && res.stderr.includes(PROD_ID));
  });

  it('makes env-from-bitwarden.sh write the exactly named note', () => {
    const plain = fakeVault(
      [item(STAGE_ID, 'rohan-api / stage'), item(PROD_ID, 'rohan-api / prod')],
      {
        [STAGE_ID]: `MONGODB_URI=${STAGE_URI}\n`,
        [PROD_ID]: `MONGODB_URI=${PROD_URI}\n`,
      }
    );
    const out = join(dirs[0], 'api.prod.env');
    const res = plain(join(scripts, 'env-from-bitwarden.sh'), ['rohan-api / prod', out]);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(readFileSync(out, 'utf8'), `MONGODB_URI=${PROD_URI}\n`);
  });
});

describe('with-api-env.mjs', () => {
  it('runs the command with the stage URI and never prints the password', () => {
    const res = withEnv(vault, ['stage', ...printUri]);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout, STAGE_URI);
    assert.match(res.stderr, /stage: rohan-api-stage:\*\*\*@cluster0\.example\.net/);
    assert.ok(!res.stderr.includes('stage-pw'));
  });

  it('refuses production when the prod note holds a stage user', () => {
    const swapped = fakeVault([item(PROD_ID, 'rohan-api / prod')], {
      [PROD_ID]: `MONGODB_URI=${STAGE_URI}\n`,
    });
    const res = withEnv(swapped, ['prod', '--yes', ...printUri]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /is a stage user, not production/);
    assert.equal(res.stdout, '');
  });

  it('asks before touching production and runs with --yes', () => {
    const unconfirmed = withEnv(vault, ['prod', ...printUri], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    assert.equal(unconfirmed.status, 1);
    assert.match(unconfirmed.stderr, /production needs a terminal to confirm/);

    const confirmed = withEnv(vault, ['prod', '--yes', ...printUri]);
    assert.equal(confirmed.status, 0, confirmed.stderr);
    assert.equal(confirmed.stdout, PROD_URI);
  });
});
