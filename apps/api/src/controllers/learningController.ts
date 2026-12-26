import type { Request, Response } from 'express';
import { isDeepStrictEqual } from 'util';
import { isValidObjectId, type Types, type UpdateQuery } from 'mongoose';
import {
  LEARNING_CODE_TRACKS,
  LEARNING_ERRORS,
  LEARNING_PROGRESS,
  LEARNING_REVISION_ACTIONS,
  LEARNING_REVISIONS_PAGE,
  LEARNING_STATUS,
  LEARNING_TRACK_VALUES,
  isOneOf,
  type LearningRevisionActionValue,
} from '@fullstack-lab/constants';
import type {
  LearningCodeReportResultDto,
  LearningItemDto,
  LearningItemRevisionDto,
  LearningReleaseDto,
  LearningReleasePreviewDto,
  LearningReleaseSnapshot,
  LearningReorderInput,
  LearningTrackDto,
  LearningTrackKey,
  LearningTrackPublicDto,
} from '@fullstack-lab/types';
import LearningItem, { type ILearningItemDb } from '../models/LearningItem';
import LearningItemRevision, { type ILearningItemRevisionDb } from '../models/LearningItemRevision';
import LearningRelease, { type ILearningReleaseDb } from '../models/LearningRelease';
import LearningTrack, { type ILearningTrackDb } from '../models/LearningTrack';
import { parseListParams, setListHeaders } from '../lib/http';
import {
  OPTIONAL_TEXT,
  hasPendingEdits,
  mergePendingEdits,
  normalizeField,
  pendingEditsUpdate,
  splitContent,
} from '../services/learning/edits';
import { dispatchRebuild } from '../services/learning/rebuild';
import { getReleaseStore, releaseObjectKey } from '../services/learning/releaseStore';
import { buildSnapshot, diffSnapshot, hasChanges, sha256 } from '../services/learning/snapshot';
import logger from '../utils/logger';
import { sanitizeMongoFilter } from '../utils/sanitizeFilter';
import { validateSchema } from '../validation';
import {
  learningApplyEditsSchema,
  learningCodeReportSchema,
  learningItemCreateSchema,
  learningItemUpdateSchema,
  learningReleaseCreateSchema,
  learningReorderSchema,
} from '../validation/learning';

export const validateLearningItemCreate = validateSchema(learningItemCreateSchema);
export const validateLearningItemUpdate = validateSchema(learningItemUpdateSchema);
export const validateLearningReorder = validateSchema(learningReorderSchema);
export const validateLearningReleaseCreate = validateSchema(learningReleaseCreateSchema);
export const validateLearningCodeReport = validateSchema(learningCodeReportSchema);
export const validateLearningApplyEdits = validateSchema(learningApplyEditsSchema);

const DUPLICATE_KEY = 11000;
const RELEASES_PAGE = 100;

type WithId<T> = T & { _id: unknown };

const releasePrefix = () => process.env.LEARNING_RELEASE_PREFIX?.trim() || 'learning';

const fail = (res: Response, status: number, error: string, extra: object = {}) =>
  res.status(status).json({ error, ...extra });

const iso = (d: Date | string | undefined) => (d instanceof Date ? d.toISOString() : (d ?? ''));

function trackParam(req: Request, res: Response): LearningTrackKey | null {
  const track = req.params.track;
  if (isOneOf(LEARNING_TRACK_VALUES, track)) return track;
  fail(res, 404, 'TRACK_NOT_FOUND');
  return null;
}

function releaseNumberParam(req: Request, res: Response): number | null {
  const raw = String(req.params.number ?? '');
  const n = /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : NaN;
  if (Number.isInteger(n)) return n;
  fail(res, 404, LEARNING_ERRORS.RELEASE_NOT_FOUND);
  return null;
}

function handleError(res: Response, err: unknown, what: string) {
  logger.error({ err }, `Learning: ${what} failed`);
  return fail(res, 500, 'LEARNING_FAILED');
}

export function toItemDto(item: WithId<ILearningItemDb>): LearningItemDto {
  const { _id, codeReport, pendingEditsAt, createdAt, updatedAt, ...rest } =
    item as WithId<ILearningItemDb> & {
      id?: string;
    };
  delete (rest as { id?: string }).id;
  return {
    id: String(_id),
    ...rest,
    needsReview: !!rest.needsReview,
    ...(codeReport
      ? { codeReport: { ...codeReport, reportedAt: iso(codeReport.reportedAt) } }
      : {}),
    ...(pendingEditsAt ? { pendingEditsAt: iso(pendingEditsAt) } : {}),
    createdAt: iso(createdAt),
    updatedAt: iso(updatedAt),
  };
}

function toTrackDto(track: WithId<ILearningTrackDb>): LearningTrackDto {
  return {
    id: String(track._id),
    key: track.key,
    title: track.title,
    description: track.description,
    repository: track.repository,
    groups: track.groups.map((g) => ({ key: g.key, title: g.title })),
    currentRelease: track.currentRelease ?? null,
    latestRelease: track.latestRelease ?? 0,
    version: track.version ?? 0,
    updatedAt: iso(track.updatedAt),
  };
}

function toReleaseDto(
  release: WithId<ILearningReleaseDb>,
  currentRelease: number | null
): LearningReleaseDto {
  return {
    id: String(release._id),
    track: release.track,
    number: release.number,
    objectKey: release.objectKey,
    checksum: release.checksum,
    itemCount: release.itemCount,
    changes: {
      added: [...(release.changes?.added ?? [])],
      removed: [...(release.changes?.removed ?? [])],
      changed: [...(release.changes?.changed ?? [])],
      groups: !!release.changes?.groups,
    },
    ...(release.notes ? { notes: release.notes } : {}),
    createdBy: release.createdBy,
    createdAt: iso(release.createdAt),
    current: release.number === currentRelease,
  };
}

const operatorName = (req: Request) => req.operator?.email ?? req.operator?.id ?? 'unknown';

const UNSET_PENDING = { pendingEdits: '', pendingEditsAt: '', pendingEditsBy: '' } as const;

/**
 * Keeps the values `item` had before `action` replaced them. Written before the change, so a
 * failed write stops the change instead of losing text; if the change then loses the version
 * check, `dropRevision` removes it again. Returns the revision id, if one was written.
 */
async function recordRevision(
  item: WithId<ILearningItemDb>,
  action: LearningRevisionActionValue,
  before: Record<string, unknown>,
  by: string
): Promise<Types.ObjectId | undefined> {
  if (!Object.keys(before).length) return undefined;
  const revision = await LearningItemRevision.create({
    item: item._id as Types.ObjectId,
    track: item.track,
    key: item.key,
    action,
    version: item.version,
    before: JSON.parse(
      JSON.stringify(Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v ?? null])))
    ),
    by,
    at: new Date(),
  });
  return revision._id as Types.ObjectId;
}

/** Removes the revision of a change that did not happen (another save won the version check). */
async function dropRevision(id: Types.ObjectId | undefined) {
  if (!id) return;
  try {
    await LearningItemRevision.deleteOne({ _id: id });
  } catch (err) {
    logger.warn(
      { err, revision: String(id) },
      'Learning: could not remove the revision of a lost save'
    );
  }
}

function toRevisionDto(r: WithId<ILearningItemRevisionDb>): LearningItemRevisionDto {
  return {
    id: String(r._id),
    itemId: String(r.item),
    track: r.track,
    key: r.key,
    action: r.action,
    version: r.version,
    before: r.before,
    by: r.by,
    at: iso(r.at),
  };
}

const bumpTrackVersion = (track: LearningTrackKey) =>
  LearningTrack.updateOne({ key: track }, { $inc: { version: 1 } });

async function loadTrack(track: LearningTrackKey) {
  return LearningTrack.findOne({ key: track }).lean<WithId<ILearningTrackDb>>();
}

/** For tracks with code, `done` needs the latest CI report to say the tests pass. */
function codeVerified(track: LearningTrackKey, item: Pick<ILearningItemDb, 'codeReport'> | null) {
  if (!LEARNING_CODE_TRACKS.includes(track)) return true;
  return !!item?.codeReport?.present && !!item.codeReport.testsPassing;
}

async function nextOrder(track: LearningTrackKey, group: string) {
  const last = await LearningItem.findOne({ track, group })
    .sort({ order: -1 })
    .select('order')
    .lean<{ order: number }>();
  return last ? last.order + 1 : 0;
}

/* ----------------------------------------------------------------------------------------
 * Public: what the sites build from. Only released (published) content is reachable.
 * -------------------------------------------------------------------------------------- */

export async function listPublicTracks(_req: Request, res: Response) {
  try {
    const tracks = await LearningTrack.find().lean<WithId<ILearningTrackDb>[]>();
    const byKey = new Map(tracks.map((t) => [t.key, t]));
    const out: LearningTrackPublicDto[] = LEARNING_TRACK_VALUES.flatMap((key) => {
      const t = byKey.get(key);
      return t
        ? [
            {
              key,
              title: t.title,
              description: t.description,
              currentRelease: t.currentRelease ?? null,
            },
          ]
        : [];
    });
    res.status(200).json(out);
  } catch (err) {
    handleError(res, err, 'list tracks');
  }
}

async function sendSnapshot(res: Response, release: ILearningReleaseDb) {
  const body = await getReleaseStore().get(release.objectKey);
  if (body === null) {
    logger.error({ objectKey: release.objectKey }, 'Learning release object is missing');
    return fail(res, 502, 'RELEASE_OBJECT_MISSING');
  }
  res.setHeader('ETag', `"${release.checksum}"`);
  res.setHeader('X-Learning-Release', String(release.number));
  res.status(200).type('application/json').send(body);
}

export async function getCurrentRelease(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  try {
    const t = await loadTrack(track);
    if (!t?.currentRelease) return fail(res, 404, LEARNING_ERRORS.RELEASE_NOT_FOUND);
    const release = await LearningRelease.findOne({ track, number: t.currentRelease }).lean();
    if (!release) return fail(res, 404, LEARNING_ERRORS.RELEASE_NOT_FOUND);
    await sendSnapshot(res, release);
  } catch (err) {
    handleError(res, err, 'read current release');
  }
}

export async function getReleaseByNumber(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  const number = releaseNumberParam(req, res);
  if (number === null) return;
  try {
    const release = await LearningRelease.findOne({ track, number }).lean();
    if (!release) return fail(res, 404, LEARNING_ERRORS.RELEASE_NOT_FOUND);
    await sendSnapshot(res, release);
  } catch (err) {
    handleError(res, err, 'read release');
  }
}

/* ----------------------------------------------------------------------------------------
 * Operators: items.
 * -------------------------------------------------------------------------------------- */

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LIST_FILTERS = ['track', 'group', 'progress', 'status', 'q', 'needsReview', 'pendingEdits'];
const isTrue = (v: unknown) => v === true || v === 'true';
const isFalse = (v: unknown) => v === false || v === 'false';
const LIST_SORTS = [
  'order',
  'title',
  'key',
  'track',
  'group',
  'progress',
  'status',
  'updatedAt',
  'createdAt',
];

export async function listItems(req: Request, res: Response) {
  try {
    const { filter, sort, limit, skip } = parseListParams(req.query as Record<string, unknown>);
    const f = sanitizeMongoFilter(filter, LIST_FILTERS);
    const query: Record<string, unknown> = {};
    for (const k of ['track', 'group', 'progress', 'status']) {
      if (typeof f[k] === 'string' && f[k]) query[k] = f[k];
    }
    if (isTrue(f.needsReview)) query.needsReview = true;
    else if (isFalse(f.needsReview)) query.needsReview = { $ne: true };
    if (isTrue(f.pendingEdits)) query.pendingEditsAt = { $exists: true };
    else if (isFalse(f.pendingEdits)) query.pendingEditsAt = { $exists: false };
    const search = typeof f.q === 'string' ? f.q.trim() : '';
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      query.$or = [{ title: re }, { key: re }, { tags: re }];
    }

    const explicitSort = req.query.sort !== undefined && LIST_SORTS.includes(sort[0]);
    const dir = sort[1] === 'DESC' ? -1 : 1;
    const order: Record<string, 1 | -1> = explicitSort
      ? { [sort[0]]: dir, _id: 1 }
      : { track: 1, group: 1, order: 1, key: 1 };

    const [total, items] = await Promise.all([
      LearningItem.countDocuments(query),
      LearningItem.find(query)
        .select('-sections -curriculum -problem -pendingEdits')
        .sort(order)
        .skip(skip)
        .limit(limit)
        .lean<WithId<ILearningItemDb>[]>(),
    ]);
    setListHeaders(res, skip, items.length, total);
    res.status(200).json(items.map(toItemDto));
  } catch (err) {
    handleError(res, err, 'list items');
  }
}

export async function getItem(req: Request, res: Response) {
  if (!isValidObjectId(req.params.id)) return fail(res, 404, 'NOT_FOUND');
  try {
    const item = await LearningItem.findById(req.params.id).lean<WithId<ILearningItemDb>>();
    if (!item) return fail(res, 404, 'NOT_FOUND');
    res.status(200).json(toItemDto(item));
  } catch (err) {
    handleError(res, err, 'read item');
  }
}

/** Splits a validated body into $set and $unset (null clears an optional field). */
function toUpdate(body: Record<string, unknown>) {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ''> = {};
  for (const [k, v] of Object.entries(body)) {
    if (k === 'version' || k === 'track' || k === 'key') continue;
    if (v === null || (OPTIONAL_TEXT.has(k) && v === '')) $unset[k] = '';
    else if (v !== undefined) $set[k] = v;
  }
  return { $set, $unset };
}

type CreateBody = Record<string, unknown> & {
  track: LearningTrackKey;
  key: string;
  group: string;
  order?: number;
  progress?: string;
};

export async function createItem(req: Request, res: Response) {
  const body = req.validatedBody as CreateBody;
  const track = body.track;
  try {
    const t = await loadTrack(track);
    if (!t) return fail(res, 404, 'TRACK_NOT_FOUND');
    if (!t.groups.some((g) => g.key === body.group)) {
      return fail(res, 422, LEARNING_ERRORS.UNKNOWN_GROUP, {
        message: `Group "${body.group}" is not in the ${track} track; add it on the order screen first.`,
      });
    }
    if (body.progress === LEARNING_PROGRESS.DONE && !codeVerified(track, null)) {
      return fail(res, 422, LEARNING_ERRORS.CODE_NOT_VERIFIED, {
        message: 'An item with code can be marked done only after CI reports its tests pass.',
      });
    }
    const { $set } = toUpdate(body);
    const created = await LearningItem.create({
      ...$set,
      track,
      key: body.key,
      order: body.order ?? (await nextOrder(track, body.group)),
      version: 1,
    });
    await bumpTrackVersion(track);
    res.status(201).json(toItemDto(created.toObject() as WithId<ILearningItemDb>));
  } catch (err) {
    if ((err as { code?: number }).code === DUPLICATE_KEY) {
      return fail(res, 409, LEARNING_ERRORS.DUPLICATE_KEY, {
        message: `The ${track} track already has an item with key "${body.key}".`,
      });
    }
    handleError(res, err, 'create item');
  }
}

async function versionConflict(res: Response, id: string) {
  const current = await LearningItem.findById(id).select('version').lean<{ version: number }>();
  if (!current) return fail(res, 404, 'NOT_FOUND');
  return fail(res, 409, LEARNING_ERRORS.VERSION_CONFLICT, {
    message: 'This item was changed since you opened it. Reload to see the newer version.',
    currentVersion: current.version,
  });
}

/**
 * Saves an item. On a published item, or any item that already has pending edits, content fields
 * (`LEARNING_CONTENT_FIELDS`) are kept as pending edits and reach a release only once applied;
 * everything else applies now. Saving content straight onto an item with pending edits would let
 * a later Apply replace the newer text with the older edit.
 */
export async function updateItem(req: Request, res: Response) {
  const { id } = req.params;
  if (!isValidObjectId(id)) return fail(res, 404, 'NOT_FOUND');
  const body = req.validatedBody as Record<string, unknown> & { version: number };
  try {
    const existing = await LearningItem.findById(id).lean<WithId<ILearningItemDb>>();
    if (!existing) return fail(res, 404, 'NOT_FOUND');
    if (existing.version !== body.version) return versionConflict(res, id);

    const holdContent = existing.status === LEARNING_STATUS.PUBLISHED || hasPendingEdits(existing);
    const { content, rest } = holdContent ? splitContent(body) : { content: {}, rest: body };
    const { $set, $unset } = toUpdate(rest);
    const groupChanged = $set.group !== undefined && $set.group !== existing.group;
    if (groupChanged) {
      const t = await loadTrack(existing.track);
      if (!t?.groups.some((g) => g.key === $set.group)) {
        return fail(res, 422, LEARNING_ERRORS.UNKNOWN_GROUP, {
          message: `Group "${String($set.group)}" is not in the ${existing.track} track.`,
        });
      }
      if ($set.order === undefined)
        $set.order = await nextOrder(existing.track, String($set.group));
    }
    const becomesDone =
      $set.progress === LEARNING_PROGRESS.DONE && existing.progress !== LEARNING_PROGRESS.DONE;
    if (becomesDone && !codeVerified(existing.track, existing)) {
      return fail(res, 422, LEARNING_ERRORS.CODE_NOT_VERIFIED, {
        message: 'Marked done only after CI reports this folder exists and its tests pass.',
        codeReport: existing.codeReport ?? null,
      });
    }
    // An imported done item is shown in progress until reviewed; clearing the flag publishes
    // the done, so it needs the same CI evidence as marking it done.
    const reviewedDone =
      $set.needsReview === false &&
      !!existing.needsReview &&
      ($set.progress ?? existing.progress) === LEARNING_PROGRESS.DONE;
    if (reviewedDone && !codeVerified(existing.track, existing)) {
      return fail(res, 422, LEARNING_ERRORS.CODE_NOT_VERIFIED, {
        message:
          'A done item with code can be marked reviewed only after CI reports its tests pass.',
        codeReport: existing.codeReport ?? null,
      });
    }

    const before: Record<string, unknown> = {};
    for (const k of [...Object.keys($set), ...Object.keys($unset)]) {
      const old = normalizeField(k, existing[k as keyof ILearningItemDb]);
      const next = k in $set ? normalizeField(k, $set[k]) : null;
      if (!isDeepStrictEqual(old, next)) before[k] = old;
    }
    if (Object.keys(content).length) {
      const pending = mergePendingEdits(existing, content);
      if (!isDeepStrictEqual(pending, existing.pendingEdits ?? null)) {
        before.pendingEdits = existing.pendingEdits ?? null;
        if (pending) {
          $set.pendingEdits = pending;
          $set.pendingEditsAt = new Date();
          $set.pendingEditsBy = operatorName(req);
        } else Object.assign($unset, UNSET_PENDING);
      }
    }
    const revision = await recordRevision(
      existing,
      LEARNING_REVISION_ACTIONS.UPDATE,
      before,
      operatorName(req)
    );

    const update: UpdateQuery<ILearningItemDb> = { $inc: { version: 1 } };
    if (Object.keys($set).length) update.$set = $set;
    if (Object.keys($unset).length) update.$unset = $unset;
    const updated = await LearningItem.findOneAndUpdate(
      { _id: id, version: body.version },
      update,
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).lean<WithId<ILearningItemDb>>();
    if (!updated) {
      await dropRevision(revision);
      return versionConflict(res, id);
    }

    await bumpTrackVersion(existing.track);
    res.status(200).json(toItemDto(updated));
  } catch (err) {
    handleError(res, err, 'update item');
  }
}

function versionQuery(req: Request, res: Response, required: boolean): number | undefined | null {
  const raw = req.query.version;
  if (raw === undefined && !required) return undefined;
  const version = Number(raw);
  if (raw === undefined || !Number.isInteger(version)) {
    fail(res, 400, 'INVALID_VERSION');
    return null;
  }
  return version;
}

export async function deleteItem(req: Request, res: Response) {
  const { id } = req.params;
  if (!isValidObjectId(id)) return fail(res, 404, 'NOT_FOUND');
  const version = versionQuery(req, res, false);
  if (version === null) return;
  try {
    const existing = await LearningItem.findById(id).lean<WithId<ILearningItemDb>>();
    if (!existing) return fail(res, 404, 'NOT_FOUND');
    if (version !== undefined && existing.version !== version) return versionConflict(res, id);
    const fields: Record<string, unknown> = { ...existing };
    for (const k of ['_id', 'version', 'createdAt', 'updatedAt']) delete fields[k];
    const revision = await recordRevision(
      existing,
      LEARNING_REVISION_ACTIONS.DELETE,
      fields,
      operatorName(req)
    );
    const deleted = await LearningItem.findOneAndDelete({
      _id: id,
      version: existing.version,
    }).lean<WithId<ILearningItemDb>>();
    if (!deleted) {
      await dropRevision(revision);
      return versionConflict(res, id);
    }
    await bumpTrackVersion(deleted.track);
    res.status(204).send();
  } catch (err) {
    handleError(res, err, 'delete item');
  }
}

const noPendingEdits = (res: Response) =>
  fail(res, 422, LEARNING_ERRORS.NO_PENDING_EDITS, { message: 'This item has no pending edits.' });

/** Writes an item's pending edits onto it, so the next release of the track includes them. */
export async function applyEdits(req: Request, res: Response) {
  const { id } = req.params;
  if (!isValidObjectId(id)) return fail(res, 404, 'NOT_FOUND');
  const { version } = req.validatedBody as { version: number };
  try {
    const existing = await LearningItem.findById(id).lean<WithId<ILearningItemDb>>();
    if (!existing) return fail(res, 404, 'NOT_FOUND');
    if (existing.version !== version) return versionConflict(res, id);
    if (!hasPendingEdits(existing)) return noPendingEdits(res);

    const edits = existing.pendingEdits!;
    const { $set, $unset } = pendingEditsUpdate(edits);
    const before = Object.fromEntries(
      Object.keys(edits).map((k) => [k, normalizeField(k, existing[k as keyof ILearningItemDb])])
    );
    const revision = await recordRevision(
      existing,
      LEARNING_REVISION_ACTIONS.APPLY_EDITS,
      before,
      operatorName(req)
    );
    const updated = await LearningItem.findOneAndUpdate(
      { _id: id, version },
      { $set, $unset: { ...$unset, ...UNSET_PENDING }, $inc: { version: 1 } },
      { returnDocument: 'after', runValidators: true }
    ).lean<WithId<ILearningItemDb>>();
    if (!updated) {
      await dropRevision(revision);
      return versionConflict(res, id);
    }
    await bumpTrackVersion(existing.track);
    res.status(200).json(toItemDto(updated));
  } catch (err) {
    handleError(res, err, 'apply edits');
  }
}

/** Drops an item's pending edits; they stay recoverable as a revision. */
export async function discardEdits(req: Request, res: Response) {
  const { id } = req.params;
  if (!isValidObjectId(id)) return fail(res, 404, 'NOT_FOUND');
  const version = versionQuery(req, res, true);
  if (version === null || version === undefined) return;
  try {
    const existing = await LearningItem.findById(id).lean<WithId<ILearningItemDb>>();
    if (!existing) return fail(res, 404, 'NOT_FOUND');
    if (existing.version !== version) return versionConflict(res, id);
    if (!hasPendingEdits(existing)) return noPendingEdits(res);
    const revision = await recordRevision(
      existing,
      LEARNING_REVISION_ACTIONS.DISCARD_EDITS,
      { pendingEdits: existing.pendingEdits },
      operatorName(req)
    );
    const updated = await LearningItem.findOneAndUpdate(
      { _id: id, version },
      { $unset: UNSET_PENDING, $inc: { version: 1 } },
      { returnDocument: 'after' }
    ).lean<WithId<ILearningItemDb>>();
    if (!updated) {
      await dropRevision(revision);
      return versionConflict(res, id);
    }
    await bumpTrackVersion(existing.track);
    res.status(200).json(toItemDto(updated));
  } catch (err) {
    handleError(res, err, 'discard edits');
  }
}

/** Earlier values of an item, newest first. Works for deleted items too. */
export async function listRevisions(req: Request, res: Response) {
  const { id } = req.params;
  if (!isValidObjectId(id)) return fail(res, 404, 'NOT_FOUND');
  try {
    const revisions = await LearningItemRevision.find({ item: id })
      .sort({ at: -1, _id: -1 })
      .limit(LEARNING_REVISIONS_PAGE)
      .lean<WithId<ILearningItemRevisionDb>[]>();
    res.status(200).json(revisions.map(toRevisionDto));
  } catch (err) {
    handleError(res, err, 'list revisions');
  }
}

/* ----------------------------------------------------------------------------------------
 * Operators: tracks and order.
 * -------------------------------------------------------------------------------------- */

export async function getTrack(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  try {
    const t = await loadTrack(track);
    if (!t) return fail(res, 404, 'TRACK_NOT_FOUND');
    res.status(200).json(toTrackDto(t));
  } catch (err) {
    handleError(res, err, 'read track');
  }
}

/**
 * Replaces the track's groups and the position of every item in one request. Every item of
 * the track must appear exactly once, so nothing is dropped by a stale screen.
 */
export async function reorderTrack(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  const body = req.validatedBody as LearningReorderInput;
  try {
    const t = await loadTrack(track);
    if (!t) return fail(res, 404, 'TRACK_NOT_FOUND');
    if (t.version !== body.version) {
      return fail(res, 409, LEARNING_ERRORS.VERSION_CONFLICT, {
        message: 'The track changed since you loaded it. Reload and reorder again.',
        currentVersion: t.version,
      });
    }

    const items = await LearningItem.find({ track })
      .select('group order')
      .lean<{ _id: unknown; group: string; order: number }[]>();
    const known = new Map(items.map((i) => [String(i._id), i]));
    const seen = new Set<string>();
    const duplicates: string[] = [];
    const unknown: string[] = [];
    for (const g of body.groups) {
      for (const id of g.items) {
        if (seen.has(id)) duplicates.push(id);
        else if (!known.has(id)) unknown.push(id);
        seen.add(id);
      }
    }
    const missing = [...known.keys()].filter((id) => !seen.has(id));
    if (duplicates.length || unknown.length || missing.length) {
      return fail(res, 422, LEARNING_ERRORS.ORDER_MISMATCH, {
        message: 'List every item of the track exactly once.',
        duplicates,
        unknown,
        missing,
      });
    }

    const claimed = await LearningTrack.findOneAndUpdate(
      { key: track, version: body.version },
      {
        $set: { groups: body.groups.map((g) => ({ key: g.key, title: g.title })) },
        $inc: { version: 1 },
      },
      { returnDocument: 'after' }
    ).lean<WithId<ILearningTrackDb>>();
    if (!claimed) {
      return fail(res, 409, LEARNING_ERRORS.VERSION_CONFLICT, {
        message: 'The track changed since you loaded it. Reload and reorder again.',
      });
    }

    // A moved item gets a new version, so an editor still open on it cannot put it back.
    const ops = body.groups.flatMap((g) =>
      g.items.flatMap((id, order) => {
        const before = known.get(id)!;
        if (before.group === g.key && before.order === order) return [];
        return [
          {
            updateOne: {
              filter: { _id: id },
              update: { $set: { group: g.key, order }, $inc: { version: 1 } },
            },
          },
        ];
      })
    );
    if (ops.length) await LearningItem.bulkWrite(ops, { ordered: false });

    res.status(200).json({ track: toTrackDto(claimed), moved: ops.length });
  } catch (err) {
    handleError(res, err, 'reorder track');
  }
}

/* ----------------------------------------------------------------------------------------
 * Operators: releases.
 * -------------------------------------------------------------------------------------- */

async function currentReleaseRecord(t: ILearningTrackDb) {
  return t.currentRelease
    ? LearningRelease.findOne({ track: t.key, number: t.currentRelease }).lean<ILearningReleaseDb>()
    : null;
}

async function publishedItems(t: ILearningTrackDb) {
  return LearningItem.find({ track: t.key, status: LEARNING_STATUS.PUBLISHED }).lean<
    ILearningItemDb[]
  >();
}

async function buildFor(t: ILearningTrackDb) {
  return buildSnapshot(t, await publishedItems(t));
}

export async function listReleases(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  try {
    const t = await loadTrack(track);
    if (!t) return fail(res, 404, 'TRACK_NOT_FOUND');
    const releases = await LearningRelease.find({ track })
      .select('-itemHashes')
      .sort({ number: -1 })
      .limit(RELEASES_PAGE)
      .lean<WithId<ILearningReleaseDb>[]>();
    res.status(200).json(releases.map((r) => toReleaseDto(r, t.currentRelease ?? null)));
  } catch (err) {
    handleError(res, err, 'list releases');
  }
}

export async function previewRelease(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  try {
    const t = await loadTrack(track);
    if (!t) return fail(res, 404, 'TRACK_NOT_FOUND');
    const items = await publishedItems(t);
    const built = buildSnapshot(t, items);
    const base = await currentReleaseRecord(t);
    const keys = (pick: (i: ILearningItemDb) => boolean) =>
      items
        .filter(pick)
        .map((i) => i.key)
        .sort();
    const preview: LearningReleasePreviewDto = {
      track,
      basedOn: t.currentRelease ?? null,
      trackVersion: t.version ?? 0,
      itemCount: built.itemCount,
      changes: diffSnapshot(built, base),
      pendingEdits: keys(hasPendingEdits),
      needsReview: keys((i) => !!i.needsReview),
    };
    res.status(200).json(preview);
  } catch (err) {
    handleError(res, err, 'preview release');
  }
}

/**
 * Snapshots the track's published items as the next numbered release, writes it once to the
 * release store, makes it current, and asks the site to rebuild.
 */
export async function createRelease(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  const { notes, trackVersion } = req.validatedBody as { notes?: string; trackVersion?: number };
  const staleTrack = (current: number) =>
    fail(res, 409, LEARNING_ERRORS.VERSION_CONFLICT, {
      message: 'Items changed since the preview. Review the changes again before publishing.',
      currentVersion: current,
    });
  try {
    const t = await loadTrack(track);
    if (!t) return fail(res, 404, 'TRACK_NOT_FOUND');
    if (trackVersion !== undefined && t.version !== trackVersion) return staleTrack(t.version);

    const built = await buildFor(t);
    const after = await loadTrack(track);
    if (!after || after.version !== t.version || after.currentRelease !== t.currentRelease) {
      return staleTrack(after?.version ?? t.version);
    }
    if (built.itemCount === 0) {
      return fail(res, 422, LEARNING_ERRORS.NOTHING_TO_RELEASE, {
        message: 'The track has no published items.',
      });
    }
    const base = await currentReleaseRecord(t);
    const changes = diffSnapshot(built, base);
    if (base && !hasChanges(changes)) {
      return fail(res, 422, LEARNING_ERRORS.NOTHING_TO_RELEASE, {
        message: `Nothing changed since release ${base.number}.`,
      });
    }

    const claimed = await LearningTrack.findOneAndUpdate(
      { key: track },
      { $inc: { latestRelease: 1 } },
      { returnDocument: 'after' }
    ).lean<ILearningTrackDb>();
    const number = claimed!.latestRelease;
    const createdAt = new Date();
    const snapshot: LearningReleaseSnapshot = {
      ...built.snapshot,
      number,
      createdAt: createdAt.toISOString(),
    };
    const json = JSON.stringify(snapshot);
    const objectKey = releaseObjectKey(releasePrefix(), track, number);
    try {
      await getReleaseStore().put(objectKey, json);
    } catch (err) {
      logger.error({ err, objectKey }, 'Learning release upload failed');
      return fail(res, 502, 'RELEASE_STORE_FAILED', {
        message: 'Could not store the release. Nothing was published; try again.',
      });
    }

    const release = await LearningRelease.create({
      track,
      number,
      objectKey,
      checksum: sha256(json),
      itemCount: built.itemCount,
      changes,
      itemHashes: built.itemHashes,
      groupsHash: built.groupsHash,
      ...(notes ? { notes } : {}),
      createdBy: req.operator?.email ?? req.operator?.id ?? 'unknown',
      createdAt,
    });
    await LearningTrack.updateOne({ key: track }, { $set: { currentRelease: number } });
    const rebuild = await dispatchRebuild({ track, release: number, reason: 'release' });

    res.status(201).json({
      release: toReleaseDto(release.toObject() as WithId<ILearningReleaseDb>, number),
      rebuild,
    });
  } catch (err) {
    handleError(res, err, 'create release');
  }
}

/** Points the sites back at an earlier release. Nothing is rewritten or deleted. */
export async function rollbackRelease(req: Request, res: Response) {
  const track = trackParam(req, res);
  if (!track) return;
  const number = releaseNumberParam(req, res);
  if (number === null) return;
  try {
    const release = await LearningRelease.findOne({ track, number })
      .select('-itemHashes')
      .lean<WithId<ILearningReleaseDb>>();
    if (!release) return fail(res, 404, LEARNING_ERRORS.RELEASE_NOT_FOUND);
    await LearningTrack.updateOne({ key: track }, { $set: { currentRelease: number } });
    const rebuild = await dispatchRebuild({ track, release: number, reason: 'rollback' });
    res.status(200).json({ release: toReleaseDto(release, number), rebuild });
  } catch (err) {
    handleError(res, err, 'roll back release');
  }
}

/* ----------------------------------------------------------------------------------------
 * CI: which code folders exist and whether their tests pass.
 * -------------------------------------------------------------------------------------- */

export async function reportCode(req: Request, res: Response) {
  const ci = req.ci!;
  const { commit, units } = req.validatedBody as {
    commit: string;
    units: { key: string; testsPassing: boolean }[];
  };
  try {
    const reported = new Map(units.map((u) => [u.key, u.testsPassing]));
    const items = await LearningItem.find({ track: ci.track })
      .select('key')
      .lean<{ _id: unknown; key: string }[]>();
    const reportedAt = new Date();
    const sha = ci.sha || commit;
    const ops = items.map((item) => ({
      updateOne: {
        filter: { _id: item._id },
        update: {
          $set: {
            codeReport: {
              present: reported.has(item.key),
              testsPassing: reported.get(item.key) ?? false,
              commit: sha,
              ref: ci.ref,
              reportedAt,
            },
          },
        },
      },
    }));
    if (ops.length) await LearningItem.bulkWrite(ops, { ordered: false });

    const knownKeys = new Set(items.map((i) => i.key));
    const result: LearningCodeReportResultDto = {
      track: ci.track,
      updated: ops.length,
      missing: items
        .filter((i) => !reported.has(i.key))
        .map((i) => i.key)
        .sort(),
      unknown: units
        .map((u) => u.key)
        .filter((k) => !knownKeys.has(k))
        .sort(),
    };
    logger.info({ ...result, repository: ci.repository, ref: ci.ref, sha }, 'Learning code report');
    res.status(200).json(result);
  } catch (err) {
    handleError(res, err, 'code report');
  }
}
