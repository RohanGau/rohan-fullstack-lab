#!/usr/bin/env node
// Runs a command with MONGODB_URI taken from the environment's Bitwarden note, so the URI is never
// pasted, written to a file or left in the shell:
//
//   export BW_SESSION="$(bw unlock --raw)"
//   node scripts/with-api-env.mjs stage -- pnpm --filter node-backend learning:import --apply
//   node scripts/with-api-env.mjs prod -- ...      # asks you to type "prod"; --yes skips that
//
// The note ("rohan-api / stage" or "rohan-api / prod") is found by exact name
// (scripts/bw-item-id.sh). The target is printed with the password masked, and a URI whose Mongo
// user does not belong to the environment is refused (stage users contain "stage", prod users must
// not): a production import once ran against stage because a loose vault search returned the
// stage note.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const NOTES = { stage: 'rohan-api / stage', prod: 'rohan-api / prod' };
const here = dirname(fileURLToPath(import.meta.url));

/** Value of NAME in dotenv text (`NAME=v`, `export NAME = "v"`), or undefined. */
export function readVar(notes, name) {
  for (const line of notes.split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*?)\\s*$`));
    if (m) return m[1].replace(/^(['"])(.*)\1$/, '$2');
  }
  return undefined;
}

/** User, host and database of a MongoDB URI; never the password. */
export function describeTarget(uri) {
  const u = new URL(uri);
  return {
    user: decodeURIComponent(u.username),
    host: u.host,
    db: u.pathname.replace(/^\//, '') || '(default)',
  };
}

/** Why `user` must not be used for `env`, or null when it may. */
export function targetProblem(env, user) {
  const stageUser = /stage/i.test(user);
  if (env === 'stage' && !stageUser)
    return `Mongo user "${user}" is not a stage user (stage users contain "stage")`;
  if (env === 'prod' && stageUser) return `Mongo user "${user}" is a stage user, not production`;
  return null;
}

function bw(args) {
  const res = spawnSync(args[0], args.slice(1), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) {
    process.stderr.write(res.stderr || `${args.join(' ')} failed\n`);
    process.exit(1);
  }
  return res.stdout;
}

async function main(argv) {
  const sep = argv.indexOf('--');
  const opts = sep === -1 ? argv : argv.slice(0, sep);
  const command = sep === -1 ? [] : argv.slice(sep + 1);
  const env = opts.find((a) => !a.startsWith('-'));
  const yes = opts.includes('--yes');
  if (!NOTES[env] || command.length === 0) {
    console.error('usage: node scripts/with-api-env.mjs <stage|prod> [--yes] -- <command...>');
    process.exit(2);
  }

  const id = bw([join(here, 'bw-item-id.sh'), NOTES[env]]).trim();
  const uri = readVar(bw(['bw', 'get', 'notes', id]), 'MONGODB_URI');
  if (!uri) {
    console.error(
      `"${NOTES[env]}" (${id}) has no MONGODB_URI line. Add it with:\n` +
        `  python3 scripts/bw-set-secret.py "${NOTES[env]}" --set MONGODB_URI`
    );
    process.exit(1);
  }
  let target;
  try {
    target = describeTarget(uri);
  } catch {
    console.error(`MONGODB_URI in "${NOTES[env]}" is not a valid URI`);
    process.exit(1);
  }
  const problem = targetProblem(env, target.user);
  if (problem) {
    console.error(`refusing: ${problem}. Fix the "${NOTES[env]}" note (${id}).`);
    process.exit(1);
  }
  console.error(`${env}: ${target.user}:***@${target.host}/${target.db} ("${NOTES[env]}", ${id})`);

  if (env === 'prod' && !yes) {
    if (!process.stdin.isTTY) {
      console.error('refusing: production needs a terminal to confirm, or --yes');
      process.exit(1);
    }
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    const answer = await rl.question('This runs against PRODUCTION. Type "prod" to continue: ');
    rl.close();
    if (answer.trim() !== 'prod') {
      console.error('cancelled');
      process.exit(1);
    }
  }

  const res = spawnSync(command[0], command.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, MONGODB_URI: uri },
  });
  process.exit(res.status ?? 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
