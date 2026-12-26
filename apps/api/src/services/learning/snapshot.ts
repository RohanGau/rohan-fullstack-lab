import crypto from 'crypto';
import {
  LEARNING_PROGRESS,
  LEARNING_SNAPSHOT_SCHEMA_VERSION,
  LEARNING_STATUS,
} from '@fullstack-lab/constants';
import type {
  LearningGroup,
  LearningReleaseChanges,
  LearningReleaseItem,
  LearningReleaseSnapshot,
  LearningTrackKey,
} from '@fullstack-lab/types';
import type { ILearningItemDb } from '../../models/LearningItem';

export interface SnapshotTrack {
  key: LearningTrackKey;
  title: string;
  description: string;
  groups: LearningGroup[];
}

/** JSON with object keys sorted at every level, so equal content always hashes the same. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export const sha256 = (text: string) => crypto.createHash('sha256').update(text).digest('hex');

/**
 * The published, public part of an item; everything else (pending edits included) stays out of
 * releases. An item nobody has reviewed yet is shown as in progress at most.
 */
export function toReleaseItem(item: ILearningItemDb): LearningReleaseItem {
  const plain = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const out: LearningReleaseItem = {
    key: item.key,
    title: item.title,
    group: item.group,
    order: item.order,
    tags: [...(item.tags ?? [])],
    sections: (item.sections ?? []).map((s) => ({ title: s.title, body: s.body })),
    progress:
      item.needsReview && item.progress === LEARNING_PROGRESS.DONE
        ? LEARNING_PROGRESS.IN_PROGRESS
        : item.progress,
  };
  if (item.summary) out.summary = item.summary;
  if (item.problem) out.problem = item.problem;
  if (item.difficulty) out.difficulty = item.difficulty;
  if (item.complexity && (item.complexity.time || item.complexity.space)) {
    out.complexity = plain(item.complexity);
  }
  if (item.livesIn) out.livesIn = item.livesIn;
  if (item.curriculum) out.curriculum = plain(item.curriculum);
  return out;
}

export interface BuiltSnapshot {
  snapshot: Omit<LearningReleaseSnapshot, 'number' | 'createdAt'>;
  itemHashes: Record<string, string>;
  groupsHash: string;
  itemCount: number;
}

/**
 * The content a release of `track` would contain now: published items only, grouped in the
 * track's group order and sorted by `order` (then key, so ties are stable).
 */
export function buildSnapshot(track: SnapshotTrack, items: ILearningItemDb[]): BuiltSnapshot {
  const published = items
    .filter((i) => i.status === LEARNING_STATUS.PUBLISHED)
    .map(toReleaseItem)
    .sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const groups = track.groups
    .map((g) => ({ key: g.key, title: g.title, items: published.filter((i) => i.group === g.key) }))
    .filter((g) => g.items.length > 0);

  const itemHashes: Record<string, string> = {};
  for (const g of groups) for (const i of g.items) itemHashes[i.key] = sha256(stableStringify(i));

  return {
    snapshot: {
      schemaVersion: LEARNING_SNAPSHOT_SCHEMA_VERSION,
      track: track.key,
      title: track.title,
      description: track.description,
      groups,
    },
    itemHashes,
    groupsHash: sha256(stableStringify(groups.map((g) => ({ key: g.key, title: g.title })))),
    itemCount: Object.keys(itemHashes).length,
  };
}

/** What changes compared with `base` (the release the sites build from now, if any). */
export function diffSnapshot(
  next: Pick<BuiltSnapshot, 'itemHashes' | 'groupsHash'>,
  base: { itemHashes: Record<string, string>; groupsHash: string } | null
): LearningReleaseChanges {
  const before = base?.itemHashes ?? {};
  const after = next.itemHashes;
  const sorted = (keys: string[]) => keys.sort();
  return {
    added: sorted(Object.keys(after).filter((k) => !(k in before))),
    removed: sorted(Object.keys(before).filter((k) => !(k in after))),
    changed: sorted(Object.keys(after).filter((k) => k in before && before[k] !== after[k])),
    groups: base ? base.groupsHash !== next.groupsHash : Object.keys(after).length > 0,
  };
}

export const hasChanges = (c: LearningReleaseChanges) =>
  c.groups || c.added.length > 0 || c.removed.length > 0 || c.changed.length > 0;
