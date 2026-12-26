import express from 'express';
import { PERMISSIONS } from '@fullstack-lab/constants';
import {
  applyEdits,
  createItem,
  createRelease,
  deleteItem,
  discardEdits,
  getCurrentRelease,
  getItem,
  getReleaseByNumber,
  getTrack,
  listItems,
  listPublicTracks,
  listReleases,
  listRevisions,
  previewRelease,
  reorderTrack,
  reportCode,
  rollbackRelease,
  updateItem,
  validateLearningApplyEdits,
  validateLearningCodeReport,
  validateLearningItemCreate,
  validateLearningItemUpdate,
  validateLearningReleaseCreate,
  validateLearningReorder,
} from '../controllers/learningController';
import { requireGithubOidc } from '../middleware/requireGithubOidc';
import { requirePermission } from '../middleware/requirePermission';

/**
 * Learning content for the JS, DSA and architecture sites (ADR-0005).
 * Public routes serve released snapshots only; everything else needs a learning Permission,
 * except the CI code report, which needs a GitHub Actions OIDC token.
 */
const router = express.Router();

const read = requirePermission(PERMISSIONS.LEARNING_READ);
const create = requirePermission(PERMISSIONS.LEARNING_CREATE);
const update = requirePermission(PERMISSIONS.LEARNING_UPDATE);
const remove = requirePermission(PERMISSIONS.LEARNING_DELETE);
const release = requirePermission(PERMISSIONS.LEARNING_RELEASE);

/**
 * @openapi
 * /api/v1/learning/tracks:
 *   get:
 *     summary: List learning tracks and the release each site builds from
 *     tags: [Learning]
 *     responses:
 *       200:
 *         description: "[{ key, title, description, currentRelease }] for js, dsa, architecture"
 */
router.get('/tracks', listPublicTracks);

/**
 * @openapi
 * /api/v1/learning/tracks/{track}/releases/current:
 *   get:
 *     summary: The release snapshot a track's site builds from
 *     description: Published items only, grouped and ordered. `ETag` is the snapshot's SHA-256.
 *     tags: [Learning]
 *     parameters:
 *       - { in: path, name: track, required: true, schema: { type: string, enum: [js, dsa, architecture] } }
 *     responses:
 *       200: { description: LearningReleaseSnapshot JSON }
 *       404: { description: Unknown track, or nothing released yet }
 */
router.get('/tracks/:track/releases/current', getCurrentRelease);

/**
 * @openapi
 * /api/v1/learning/tracks/{track}/releases/preview:
 *   get:
 *     summary: What publishing now would change, compared with the current release
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: track, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: "{ basedOn, trackVersion, itemCount, changes: { added, removed, changed, groups }, pendingEdits, needsReview }" }
 *       403: { description: Missing learning:read }
 */
router.get('/tracks/:track/releases/preview', read, previewRelease);

/**
 * @openapi
 * /api/v1/learning/tracks/{track}/releases/{number}:
 *   get:
 *     summary: A specific release snapshot (releases never change once written)
 *     tags: [Learning]
 *     parameters:
 *       - { in: path, name: track, required: true, schema: { type: string } }
 *       - { in: path, name: number, required: true, schema: { type: integer, minimum: 1 } }
 *     responses:
 *       200: { description: LearningReleaseSnapshot JSON }
 *       404: { description: No such release }
 */
router.get('/tracks/:track/releases/:number', getReleaseByNumber);

/**
 * @openapi
 * /api/v1/learning/tracks/{track}/releases:
 *   get:
 *     summary: Release history of a track, newest first (at most 100)
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "LearningReleaseDto[]; `current` marks the one the site builds from" }
 *   post:
 *     summary: Publish the track's published items as the next release
 *     description: >
 *       Writes the snapshot once to R2, makes it current and asks the track's repo to
 *       rebuild (`rebuild`: dispatched, skipped or failed). Send the `trackVersion` from the
 *       preview to get 409 if anything changed since.
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               notes: { type: string, maxLength: 2000 }
 *               trackVersion: { type: integer }
 *     responses:
 *       201: { description: "{ release, rebuild }" }
 *       409: { description: The track changed since the preview }
 *       422: { description: "NOTHING_TO_RELEASE: no published items, or nothing changed" }
 *       502: { description: The release could not be stored; nothing was published }
 */
router.get('/tracks/:track/releases', read, listReleases);
router.post('/tracks/:track/releases', release, validateLearningReleaseCreate, createRelease);

/**
 * @openapi
 * /api/v1/learning/tracks/{track}/releases/{number}/rollback:
 *   post:
 *     summary: Make an earlier release current again and rebuild the site from it
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "{ release, rebuild }" }
 *       404: { description: No such release }
 */
router.post('/tracks/:track/releases/:number/rollback', release, rollbackRelease);

/**
 * @openapi
 * /api/v1/learning/tracks/{track}:
 *   get:
 *     summary: A track with its groups, version and release pointers (Operators)
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: LearningTrackDto }
 */
router.get('/tracks/:track', read, getTrack);

/**
 * @openapi
 * /api/v1/learning/tracks/{track}/order:
 *   put:
 *     summary: Set the track's groups and the position of every item
 *     description: Every item of the track must be listed exactly once. Moved items get a new version.
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [version, groups]
 *             properties:
 *               version: { type: integer, description: Track version the Operator saw }
 *               groups:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     key: { type: string }
 *                     title: { type: string }
 *                     items: { type: array, items: { type: string, description: Item id } }
 *     responses:
 *       200: { description: "{ track, moved }" }
 *       409: { description: The track changed since it was loaded }
 *       422: { description: "ORDER_MISMATCH: an item is missing, unknown or listed twice" }
 */
router.put('/tracks/:track/order', update, validateLearningReorder, reorderTrack);

/**
 * @openapi
 * /api/v1/learning/items:
 *   get:
 *     summary: List learning items (Operators, all statuses)
 *     description: "filter: track, group, progress, status, needsReview, pendingEdits, q. Sorted by track, group and order unless `sort` is given. At most 100 per page."
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "LearningItemDto[] without sections or curriculum; X-Total-Count header" }
 *   post:
 *     summary: Create a learning item
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: LearningItemDto }
 *       409: { description: "DUPLICATE_KEY: the track already has this key" }
 *       422: { description: "UNKNOWN_GROUP, or CODE_NOT_VERIFIED for done without a passing CI report" }
 */
router.get('/items', read, listItems);
router.post('/items', create, validateLearningItemCreate, createItem);

/**
 * @openapi
 * /api/v1/learning/items/{id}:
 *   get:
 *     summary: A learning item with its full content
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: LearningItemDto }
 *       404: { description: Not found }
 *   put:
 *     summary: Update a learning item
 *     description: >
 *       `version` must equal the stored version, or nothing is written and the answer is 409
 *       with `currentVersion`. `null` clears an optional field. On a published item, content
 *       fields (title, summary, problem, tags, sections, difficulty, complexity, livesIn,
 *       curriculum) are kept in `pendingEdits` until applied; the rest applies now. Marking a
 *       js or dsa item done, or clearing `needsReview` on a done one, needs CI to have
 *       reported its folder present with passing tests. The earlier values are kept as a
 *       revision.
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: LearningItemDto with the new version }
 *       409: { description: VERSION_CONFLICT }
 *       422: { description: "CODE_NOT_VERIFIED or UNKNOWN_GROUP" }
 *   delete:
 *     summary: Delete a learning item
 *     description: Pass `?version=` to delete only the version you saw (409 otherwise).
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       204: { description: Deleted }
 *       409: { description: VERSION_CONFLICT }
 */
router.get('/items/:id', read, getItem);
router.put('/items/:id', update, validateLearningItemUpdate, updateItem);
router.delete('/items/:id', remove, deleteItem);

/**
 * @openapi
 * /api/v1/learning/items/{id}/edits/apply:
 *   post:
 *     summary: Apply a published item's pending edits, so the next release includes them
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [version], properties: { version: { type: integer } } }
 *     responses:
 *       200: { description: LearningItemDto with the new version }
 *       409: { description: VERSION_CONFLICT }
 *       422: { description: NO_PENDING_EDITS }
 * /api/v1/learning/items/{id}/edits:
 *   delete:
 *     summary: Discard a published item's pending edits (kept as a revision)
 *     description: "`?version=` is required."
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: LearningItemDto with the new version }
 *       409: { description: VERSION_CONFLICT }
 *       422: { description: NO_PENDING_EDITS }
 * /api/v1/learning/items/{id}/revisions:
 *   get:
 *     summary: Earlier values of an item, newest first (at most 50; deleted items too)
 *     tags: [Learning]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: "LearningItemRevisionDto[]" }
 */
router.post('/items/:id/edits/apply', update, validateLearningApplyEdits, applyEdits);
router.delete('/items/:id/edits', update, discardEdits);
router.get('/items/:id/revisions', read, listRevisions);

/**
 * @openapi
 * /api/v1/learning/ci/code-report:
 *   post:
 *     summary: CI reports which code folders exist and whether their tests pass
 *     description: >
 *       Authenticated by a GitHub Actions OIDC token (no stored secret). Only
 *       RohanGau/js-fundamentals (js) and RohanGau/data-structure-and-algorithm (dsa) on main
 *       or develop may report. Every item of the track not in `units` is recorded as absent.
 *     tags: [Learning]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [commit, units]
 *             properties:
 *               commit: { type: string }
 *               units:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     key: { type: string }
 *                     testsPassing: { type: boolean }
 *     responses:
 *       200: { description: "{ track, updated, missing, unknown }" }
 *       401: { description: Missing or invalid OIDC token }
 *       403: { description: Repository or branch not allowed }
 */
router.post('/ci/code-report', requireGithubOidc, validateLearningCodeReport, reportCode);

export default router;
