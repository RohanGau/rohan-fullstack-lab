/**
 * Imports learning content from the three site repos into MongoDB (ADR-0005, step 3).
 *
 *   pnpm learning:import:stage --apply   # from the repo root: MONGODB_URI from the vault (docs/SECRETS.md)
 *   pnpm learning:import:prod --apply    # same for production, after a typed confirmation
 *   pnpm --filter node-backend learning:import                 # dry run, all tracks
 *   pnpm --filter node-backend learning:import -- --apply      # write, then verify
 *   pnpm --filter node-backend learning:import -- --track dsa --from ~/work
 *   pnpm --filter node-backend learning:import -- --check     # parse and verify only, no database
 *   pnpm --filter node-backend learning:import -- --apply --force --track js  # over a released track
 *
 * `--from` is the folder holding the repos (default: the parent of this repo). Every run checks
 * that the parsed items rebuild their source files and pass the API's input rules; `--apply`
 * then writes and checks the stored items the same way. Exits 1 on any difference.
 * New and changed items are flagged needsReview. Re-running is safe until a track has a release;
 * after that the admin panel owns its content and `--apply` refuses the track unless `--force`
 * is given (titles, order, notes and progress would be overwritten; earlier values are kept as
 * revisions).
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { LEARNING_TRACK_VALUES } from '@fullstack-lab/constants';
import type { LearningTrackKey } from '@fullstack-lab/types';
import LearningItem from '../models/LearningItem';
import { ensureLearningTracks } from '../services/learning/tracks';
import { TrackAlreadyReleasedError, applyImport } from '../services/learning/import/apply';
import { parseArchitecture } from '../services/learning/import/architecture';
import { parseCodeTrack } from '../services/learning/import/codeTrack';
import type { TrackImport } from '../services/learning/import/types';
import { validateImport, verifyImport } from '../services/learning/import/verify';

const REPOS: Record<LearningTrackKey, string> = {
  js: 'js-fundamentals',
  dsa: 'data-structure-and-algorithm',
  architecture: 'frontend-architecture-lab',
};

function readTree(root: string, keep: (file: string) => boolean): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (keep(entry.name)) {
        out[path.relative(root, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
      }
    }
  };
  walk(root);
  return out;
}

export function readTrack(track: LearningTrackKey, from: string): TrackImport {
  const repo = path.join(from, REPOS[track]);
  const read = (p: string) => fs.readFileSync(path.join(repo, p), 'utf8');
  if (track === 'architecture') {
    const notesDir = path.join(repo, 'docs/topics');
    const notes = Object.fromEntries(
      fs
        .readdirSync(notesDir)
        .filter((f) => f.endsWith('.md'))
        .map((f) => [f.replace(/\.md$/, ''), fs.readFileSync(path.join(notesDir, f), 'utf8')])
    );
    return parseArchitecture({
      topicsSource: read('site/src/modules/content/topics.ts'),
      tracker: read('docs/TRACKER.md'),
      roadmap: read('docs/curriculum/roadmap.txt'),
      notes,
    });
  }
  const root = track === 'js' ? 'src' : 'problems';
  return parseCodeTrack({
    track,
    root: `${root}/`,
    tracker: read('docs/TRACKER.md'),
    files: readTree(path.join(repo, root), (f) => /\.(ts|js|md)$/.test(f)),
  });
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function main(): Promise<number> {
  dotenv.config();
  const apply = process.argv.includes('--apply');
  const force = process.argv.includes('--force');
  const from = path.resolve(arg('from') ?? path.join(__dirname, '../../../../..'));
  const only = arg('track');
  if (only && !(LEARNING_TRACK_VALUES as readonly string[]).includes(only)) {
    console.error(`--track must be one of ${LEARNING_TRACK_VALUES.join(', ')}`);
    return 1;
  }
  const tracks = (only ? [only] : LEARNING_TRACK_VALUES) as LearningTrackKey[];

  const imports = tracks.map((t) => readTrack(t, from));
  let failures = 0;
  for (const imp of imports) {
    const problems = [...validateImport(imp), ...verifyImport(imp, imp.items)];
    failures += problems.length;
    console.log(
      `\n${imp.track}: ${imp.items.length} items in ${imp.groups.length} groups from ${REPOS[imp.track]}`
    );
    for (const p of problems) console.log(`  FAIL ${p}`);
    for (const s of imp.skipped) console.log(`  left in git: ${s}`);
  }
  if (failures) {
    console.error(`\n${failures} problem(s) in the source; nothing written.`);
    return 1;
  }
  if (process.argv.includes('--check')) return 0;

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is not set');
    return 1;
  }
  await mongoose.connect(uri);
  try {
    await ensureLearningTracks();
    for (const imp of imports) {
      let s;
      try {
        s = await applyImport(imp, { dryRun: !apply, force });
      } catch (err) {
        if (!(err instanceof TrackAlreadyReleasedError)) throw err;
        console.error(`\n${imp.track}: ${err.message}`);
        failures++;
        continue;
      }
      if (s.released && !apply) {
        console.log(
          `\n${imp.track}: has release ${s.released}; --apply would refuse it without --force`
        );
      }
      console.log(
        `\n${imp.track}${apply ? '' : ' (dry run)'}: ${s.created.length} new, ${s.updated.length} changed, ${s.unchanged} unchanged${s.groupsChanged ? ', groups changed' : ''}`
      );
      if (s.updated.length) console.log(`  changed: ${s.updated.join(', ')}`);
      if (s.extra.length) console.log(`  only in the database (kept): ${s.extra.join(', ')}`);
      if (!apply) continue;
      const stored = await LearningItem.find({ track: imp.track }).lean();
      const diffs = verifyImport(imp, stored);
      failures += diffs.length;
      for (const d of diffs) console.log(`  FAIL ${d}`);
      if (!diffs.length) console.log(`  verified: ${imp.items.length} items rebuild their sources`);
    }
  } finally {
    await mongoose.disconnect();
  }
  if (!apply) console.log('\nDry run: pass --apply to write.');
  return failures ? 1 : 0;
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err);
      process.exit(1);
    }
  );
}
