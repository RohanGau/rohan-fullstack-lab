/**
 * Writes an import to MongoDB. Idempotent: an item whose imported fields already match is left
 * alone (same version), a changed one gets one version bump, a new one is created published.
 * New and changed items are flagged `needsReview`: nobody has checked imported notes, so a
 * release shows them as in progress at most until an Operator reviews them. Fields the files
 * do not have (tags, difficulty, status of an existing item, CI reports, pending edits and
 * practice-step evidence) are never overwritten. Items only in the database are reported, not
 * deleted. Writes go straight to the models, so the API's done gate does not apply: the
 * repos' own gates already decided `done` (ADR-0005). Once a track has a release, the admin
 * panel owns its content, so writing needs `force`; replaced values are kept as revisions.
 */
import { LEARNING_REVISION_ACTIONS, LEARNING_STATUS } from '@fullstack-lab/constants';
import type { Types } from 'mongoose';
import type { LearningGroup } from '@fullstack-lab/types';
import LearningItem, { type ILearningItemDb } from '../../../models/LearningItem';
import LearningItemRevision from '../../../models/LearningItemRevision';
import LearningTrack, { type ILearningTrackDb } from '../../../models/LearningTrack';
import { hasPendingEdits } from '../edits';
import { stableStringify } from '../snapshot';
import { keepPracticeProgress } from './architecture';
import type { ImportedItem, TrackImport } from './types';

const SET = ['title', 'group', 'order', 'sections', 'progress'] as const;
const OPTIONAL = ['problem', 'complexity', 'livesIn', 'curriculum'] as const;

export interface ApplySummary {
  created: string[];
  updated: string[];
  unchanged: number;
  /** Items in the database that the files do not have; left as they are. */
  extra: string[];
  groupsChanged: boolean;
  /** Latest release of the track; writing over a released track needs `force`. */
  released: number;
}

export class TrackAlreadyReleasedError extends Error {
  constructor(track: string, release: number) {
    super(
      `${track} already has release ${release}, so the admin panel owns its content and an import would overwrite edits made there. Pass --force to import anyway (replaced values are kept as revisions).`
    );
  }
}

const plain = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
const imported = (item: Partial<ImportedItem>) =>
  stableStringify(
    plain(Object.fromEntries([...SET, ...OPTIONAL].map((f) => [f, item[f] ?? null])))
  );

function mergeGroups(
  imp: LearningGroup[],
  existing: LearningGroup[],
  extraItemGroups: Set<string>
): LearningGroup[] {
  const keep = existing.filter(
    (g) => !imp.some((i) => i.key === g.key) && extraItemGroups.has(g.key)
  );
  return [...imp, ...keep];
}

export async function applyImport(
  imp: TrackImport,
  { dryRun, force = false }: { dryRun: boolean; force?: boolean }
): Promise<ApplySummary> {
  const track = await LearningTrack.findOne({ key: imp.track }).lean<ILearningTrackDb>();
  if (!track)
    throw new Error(
      `track ${imp.track} does not exist; boot the API once or run ensureLearningTracks`
    );
  const released = track.latestRelease ?? 0;
  if (!dryRun && released > 0 && !force) throw new TrackAlreadyReleasedError(imp.track, released);
  const existing = await LearningItem.find({ track: imp.track }).lean<
    (ILearningItemDb & { _id: unknown; version: number })[]
  >();
  const byKey = new Map(existing.map((e) => [e.key, e]));
  const summary: ApplySummary = {
    created: [],
    updated: [],
    unchanged: 0,
    extra: [],
    groupsChanged: false,
    released,
  };

  for (const item of imp.items) {
    const old = byKey.get(item.key);
    if (!old) {
      summary.created.push(item.key);
      if (!dryRun) {
        await LearningItem.create({
          ...item,
          status: LEARNING_STATUS.PUBLISHED,
          needsReview: true,
          version: 1,
        });
      }
      continue;
    }
    const next: ImportedItem = { ...item };
    if (next.curriculum) {
      next.curriculum = {
        ...next.curriculum,
        practiceSteps: keepPracticeProgress(
          next.curriculum.practiceSteps,
          old.curriculum?.practiceSteps
        ),
      };
    }
    if (imported(next) === imported(old)) {
      summary.unchanged++;
      continue;
    }
    summary.updated.push(item.key);
    if (dryRun) continue;
    const $set: Record<string, unknown> = { needsReview: true };
    const $unset: Record<string, ''> = {};
    for (const f of SET) $set[f] = next[f];
    for (const f of OPTIONAL) {
      if (next[f] === undefined) $unset[f] = '';
      else $set[f] = next[f];
    }
    const before: Record<string, unknown> = Object.fromEntries(
      [...SET, ...OPTIONAL].map((f) => [f, old[f] ?? null])
    );
    // Pending edits were written against the text the import replaces; applying them later would
    // undo the import, so they are dropped here and kept in the revision.
    if (hasPendingEdits(old)) {
      before.pendingEdits = old.pendingEdits;
      Object.assign($unset, { pendingEdits: '', pendingEditsAt: '', pendingEditsBy: '' });
    }
    const revision = await LearningItemRevision.create({
      item: old._id as Types.ObjectId,
      track: imp.track,
      key: item.key,
      action: LEARNING_REVISION_ACTIONS.IMPORT,
      version: old.version,
      before: plain(before),
      by: 'import',
      at: new Date(),
    });
    const res = await LearningItem.updateOne(
      { _id: old._id, version: old.version },
      { $set, $unset, $inc: { version: 1 } },
      { runValidators: true }
    );
    if (res.modifiedCount !== 1) {
      await LearningItemRevision.deleteOne({ _id: revision._id });
      throw new Error(`${imp.track}/${item.key} changed while importing; run the import again`);
    }
  }

  const importedKeys = new Set(imp.items.map((i) => i.key));
  const extras = existing.filter((e) => !importedKeys.has(e.key));
  summary.extra = extras.map((e) => e.key);
  const groups = mergeGroups(imp.groups, track.groups ?? [], new Set(extras.map((e) => e.group)));
  summary.groupsChanged =
    stableStringify(plain(groups)) !== stableStringify(plain(track.groups ?? []));

  const changed = summary.created.length + summary.updated.length > 0 || summary.groupsChanged;
  if (!dryRun && changed) {
    await LearningTrack.updateOne({ key: imp.track }, { $set: { groups }, $inc: { version: 1 } });
  }
  return summary;
}
