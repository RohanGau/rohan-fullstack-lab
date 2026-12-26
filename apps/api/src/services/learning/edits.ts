/**
 * Unfinished edits of published items. Content fields saved on a published item wait in
 * `pendingEdits` until an Operator applies them, so a release never picks up half an edit.
 */
import { isDeepStrictEqual } from 'util';
import { LEARNING_CONTENT_FIELDS, type LearningContentField } from '@fullstack-lab/constants';
import type { LearningPendingEdits } from '@fullstack-lab/types';
import type { ILearningItemDb } from '../../models/LearningItem';

const CONTENT = new Set<string>(LEARNING_CONTENT_FIELDS);
/** Optional text fields where '' means "not set". */
export const OPTIONAL_TEXT = new Set(['summary', 'problem', 'livesIn']);

const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

/** A field value as the API compares it: unset, null and an empty optional text are all null. */
export function normalizeField(field: string, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value === '' && OPTIONAL_TEXT.has(field)) return null;
  return plain(value);
}

export const isContentField = (field: string): field is LearningContentField => CONTENT.has(field);

/** Splits an update body into content fields and everything else. */
export function splitContent(body: Record<string, unknown>) {
  const content: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) (isContentField(k) ? content : rest)[k] = v;
  return { content, rest };
}

/**
 * The item's pending edits after `content` is saved on top of them. A field saved back to its
 * live value is dropped; null when nothing differs from the live item any more.
 */
export function mergePendingEdits(
  item: Pick<ILearningItemDb, LearningContentField | 'pendingEdits'>,
  content: Record<string, unknown>
): LearningPendingEdits | null {
  const next: Record<string, unknown> = { ...(item.pendingEdits ?? {}) };
  for (const [field, value] of Object.entries(content)) {
    if (value === undefined) continue;
    const wanted = normalizeField(field, value);
    const live = normalizeField(field, item[field as LearningContentField]);
    if (isDeepStrictEqual(wanted, live)) delete next[field];
    else next[field] = wanted;
  }
  return Object.keys(next).length ? (next as LearningPendingEdits) : null;
}

/** $set and $unset that write pending edits onto the item itself. */
export function pendingEditsUpdate(edits: LearningPendingEdits) {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ''> = {};
  for (const [field, value] of Object.entries(edits)) {
    if (normalizeField(field, value) === null) $unset[field] = '';
    else $set[field] = value;
  }
  return { $set, $unset };
}

export const hasPendingEdits = (item: Pick<ILearningItemDb, 'pendingEdits'>) =>
  !!item.pendingEdits && Object.keys(item.pendingEdits).length > 0;
