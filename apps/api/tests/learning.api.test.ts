/**
 * The Learning API (ADR-0005) over HTTP against the real app and an in-memory MongoDB.
 * Releases go to an in-memory store, rebuilds to a recorder, and CI tokens are signed with
 * a local RSA key standing in for GitHub's.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { LEARNING_OIDC } from '@fullstack-lab/constants';
import type { LearningReleaseSnapshot } from '@fullstack-lab/types';
import { serveTestApp } from './helpers/app';
import { clearTestDb, startTestDb, stopTestDb } from './helpers/db';
import { bearer, operatorWithToken } from './helpers/operators';
import AuditLog from '../src/models/AuditLog';
import LearningItem from '../src/models/LearningItem';
import LearningItemRevision from '../src/models/LearningItemRevision';
import LearningRelease from '../src/models/LearningRelease';
import LearningTrack from '../src/models/LearningTrack';
import Role from '../src/models/Role';
import { bootstrapAccessControl } from '../src/services/accessControlBootstrap';
import { githubJwksProvider, setSigningKeyProvider } from '../src/services/learning/githubOidc';
import { setRebuildDispatcher, type RebuildRequest } from '../src/services/learning/rebuild';
import { MemoryReleaseStore, setReleaseStore } from '../src/services/learning/releaseStore';
import { ensureLearningTracks } from '../src/services/learning/tracks';

const app = serveTestApp();
const L = '/api/v1/learning';

let store: MemoryReleaseStore;
let rebuilds: RebuildRequest[];
let editor: Record<string, string>;

beforeAll(startTestDb, 60000);
afterAll(async () => {
  setReleaseStore(null);
  setRebuildDispatcher(null);
  setSigningKeyProvider(null);
  await stopTestDb();
});

beforeEach(async () => {
  await clearTestDb();
  await bootstrapAccessControl();
  await ensureLearningTracks();
  await LearningTrack.updateOne(
    { key: 'js' },
    {
      $set: {
        groups: [
          { key: 'core', title: 'Core' },
          { key: 'patterns', title: 'Patterns' },
        ],
      },
    }
  );
  await LearningTrack.updateOne(
    { key: 'architecture' },
    { $set: { groups: [{ key: 'core', title: 'Core curriculum' }] } }
  );
  store = new MemoryReleaseStore();
  setReleaseStore(store);
  rebuilds = [];
  setRebuildDispatcher(async (req) => {
    rebuilds.push(req);
    return 'dispatched';
  });
  editor = bearer((await operatorWithToken('editor@example.com', ['content_manager'])).token);
});

afterEach(() => vi.restoreAllMocks());

const newItem = (over: Record<string, unknown> = {}) => ({
  track: 'js',
  key: 'core/throttle',
  title: 'Throttle',
  group: 'core',
  sections: [
    { title: '', body: '# Throttle\n\n' },
    { title: '1. Pitch', body: 'Limit calls.\n' },
  ],
  ...over,
});

async function createItem(over: Record<string, unknown> = {}) {
  const res = await request(app).post(`${L}/items`).set(editor).send(newItem(over));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string; version: number; order: number; key: string };
}

describe('permissions', () => {
  it('refuses anonymous Operators routes with 401 and a viewer with 403', async () => {
    expect((await request(app).get(`${L}/items`)).status).toBe(401);
    expect((await request(app).post(`${L}/items`).send(newItem())).status).toBe(401);
    expect((await request(app).post(`${L}/tracks/js/releases`).send({})).status).toBe(401);

    const viewer = bearer((await operatorWithToken('viewer@example.com', ['viewer'])).token);
    expect((await request(app).get(`${L}/items`).set(viewer)).status).toBe(403);
    expect((await request(app).post(`${L}/items`).set(viewer).send(newItem())).status).toBe(403);
  });

  it('needs learning:release to publish, separately from editing', async () => {
    await Role.create({
      name: 'writer',
      permissions: ['learning:read', 'learning:create', 'learning:update'],
    });
    const writer = bearer((await operatorWithToken('writer@example.com', ['writer'])).token);
    expect((await request(app).post(`${L}/items`).set(writer).send(newItem())).status).toBe(201);
    expect((await request(app).post(`${L}/tracks/js/releases`).set(writer).send({})).status).toBe(
      403
    );
  });

  it('serves the public track list without signing in', async () => {
    const res = await request(app).get(`${L}/tracks`);
    expect(res.status).toBe(200);
    expect(res.body.map((t: { key: string }) => t.key)).toEqual(['js', 'dsa', 'architecture']);
    expect(res.body[0]).toEqual({
      key: 'js',
      title: 'JavaScript fundamentals',
      description: expect.any(String),
      currentRelease: null,
    });
  });
});

describe('items', () => {
  it('creates an item at the end of its group, with version 1', async () => {
    const first = await createItem();
    const second = await createItem({ key: 'core/debounce', title: 'Debounce' });
    expect(first).toMatchObject({ version: 1, order: 0, progress: 'todo', status: 'draft' });
    expect(second.order).toBe(1);
  });

  it('answers 409 for a key the track already has, and 422 for an unknown group', async () => {
    await createItem();
    const dup = await request(app).post(`${L}/items`).set(editor).send(newItem());
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('DUPLICATE_KEY');

    const group = await request(app)
      .post(`${L}/items`)
      .set(editor)
      .send(newItem({ key: 'x/y', group: 'nope' }));
    expect(group.status).toBe(422);
    expect(group.body.error).toBe('UNKNOWN_GROUP');
  });

  it('validates keys, headings and enums with 400', async () => {
    for (const bad of [
      { key: '../etc' },
      { sections: [{ title: 'two\nlines', body: '' }] },
      { progress: 'finished' },
      { track: 'rust' },
    ]) {
      const res = await request(app).post(`${L}/items`).set(editor).send(newItem(bad));
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('refuses a save from an out-of-date version with 409 and writes nothing', async () => {
    const item = await createItem();
    const ok = await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, title: 'Throttle (leading edge)' });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(2);

    const stale = await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, title: 'Overwritten' });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ error: 'VERSION_CONFLICT', currentVersion: 2 });
    expect((await LearningItem.findById(item.id))!.title).toBe('Throttle (leading edge)');
  });

  it('clears an optional field when it is sent as null', async () => {
    const js = await createItem({ complexity: { time: 'O(1)' } });
    const res = await request(app)
      .put(`${L}/items/${js.id}`)
      .set(editor)
      .send({ version: 1, complexity: null });
    expect(res.status).toBe(200);
    expect(res.body.complexity).toBeUndefined();
  });

  it('deletes only the version the Operator saw', async () => {
    const item = await createItem();
    await request(app).put(`${L}/items/${item.id}`).set(editor).send({ version: 1, title: 'New' });
    expect((await request(app).delete(`${L}/items/${item.id}?version=1`).set(editor)).status).toBe(
      409
    );
    expect((await request(app).delete(`${L}/items/${item.id}?version=2`).set(editor)).status).toBe(
      204
    );
    expect((await request(app).delete(`${L}/items/${item.id}`).set(editor)).status).toBe(404);
  });

  it('keeps a problem statement verbatim, indentation included', async () => {
    const problem = 'Reverse a list.\n\n    1 -> 2 -> 3\n    3 -> 2 -> 1\n';
    const { id } = await createItem({ problem });
    const res = await request(app).get(`${L}/items/${id}`).set(editor);
    expect(res.body.problem).toBe(problem);
  });

  it('lists with filters, without the heavy content fields', async () => {
    await createItem({ problem: 'Limit calls.' });
    await createItem({ key: 'patterns/EventEmitter', title: 'Event emitter', group: 'patterns' });
    await createItem({
      track: 'architecture',
      key: 'browser-internals',
      title: 'Browser internals',
      group: 'core',
    });

    const js = await request(app)
      .get(`${L}/items`)
      .query({ filter: JSON.stringify({ track: 'js' }) })
      .set(editor);
    expect(js.status).toBe(200);
    expect(js.body.map((i: { key: string }) => i.key)).toEqual([
      'core/throttle',
      'patterns/EventEmitter',
    ]);
    expect(js.body[0].sections).toBeUndefined();
    expect(js.body[0].problem).toBeUndefined();
    expect(js.headers['x-total-count']).toBe('2');

    const search = await request(app)
      .get(`${L}/items`)
      .query({ filter: JSON.stringify({ q: 'emitter' }) })
      .set(editor);
    expect(search.body.map((i: { key: string }) => i.key)).toEqual(['patterns/EventEmitter']);

    const injected = await request(app)
      .get(`${L}/items`)
      .query({ filter: JSON.stringify({ track: { $ne: 'x' } }) })
      .set(editor);
    expect(injected.status).toBe(200);
    expect(injected.headers['x-total-count']).toBe('3');
  });
});

describe('done needs passing tests for code tracks', () => {
  it('refuses done for a js item until CI reports its tests pass', async () => {
    const item = await createItem();
    const early = await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, progress: 'done' });
    expect(early.status).toBe(422);
    expect(early.body.error).toBe('CODE_NOT_VERIFIED');

    await LearningItem.updateOne(
      { _id: item.id },
      {
        $set: {
          codeReport: {
            present: true,
            testsPassing: false,
            commit: 'abc1234',
            ref: 'refs/heads/main',
            reportedAt: new Date(),
          },
        },
      }
    );
    expect(
      (
        await request(app)
          .put(`${L}/items/${item.id}`)
          .set(editor)
          .send({ version: 1, progress: 'done' })
      ).status
    ).toBe(422);

    await LearningItem.updateOne({ _id: item.id }, { $set: { 'codeReport.testsPassing': true } });
    const ok = await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, progress: 'done' });
    expect(ok.status).toBe(200);
    expect(ok.body.progress).toBe('done');
  });

  it('refuses creating a js item as done, but allows it for architecture', async () => {
    const js = await request(app)
      .post(`${L}/items`)
      .set(editor)
      .send(newItem({ progress: 'done' }));
    expect(js.status).toBe(422);
    await createItem({
      track: 'architecture',
      key: 'browser-internals',
      group: 'core',
      progress: 'done',
    });
  });
});

describe('reorder', () => {
  async function trackVersion(track = 'js') {
    return (await request(app).get(`${L}/tracks/${track}`).set(editor)).body.version as number;
  }

  it('moves items between groups and renames groups in one request', async () => {
    const a = await createItem();
    const b = await createItem({ key: 'core/debounce', title: 'Debounce' });
    const c = await createItem({
      key: 'patterns/EventEmitter',
      title: 'Emitter',
      group: 'patterns',
    });
    const res = await request(app)
      .put(`${L}/tracks/js/order`)
      .set(editor)
      .send({
        version: await trackVersion(),
        groups: [
          { key: 'patterns', title: 'Design patterns', items: [c.id, a.id] },
          { key: 'core', title: 'Core', items: [b.id] },
        ],
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.track.groups).toEqual([
      { key: 'patterns', title: 'Design patterns' },
      { key: 'core', title: 'Core' },
    ]);
    const moved = await LearningItem.findById(a.id);
    expect(moved).toMatchObject({ group: 'patterns', order: 1, version: 2 });
    expect((await LearningItem.findById(c.id))!.version).toBe(1); // unchanged position

    // An editor still open on the moved item cannot put it back.
    const stale = await request(app)
      .put(`${L}/items/${a.id}`)
      .set(editor)
      .send({ version: 1, group: 'core' });
    expect(stale.status).toBe(409);
  });

  it('refuses a list that drops or repeats an item, and a stale track version', async () => {
    const a = await createItem();
    await createItem({ key: 'core/debounce' });
    const version = await trackVersion();
    const dropped = await request(app)
      .put(`${L}/tracks/js/order`)
      .set(editor)
      .send({ version, groups: [{ key: 'core', title: 'Core', items: [a.id, a.id] }] });
    expect(dropped.status).toBe(422);
    expect(dropped.body.error).toBe('ORDER_MISMATCH');
    expect(dropped.body.duplicates).toEqual([a.id]);
    expect(dropped.body.missing).toHaveLength(1);

    const stale = await request(app)
      .put(`${L}/tracks/js/order`)
      .set(editor)
      .send({ version: version - 1, groups: [] });
    expect(stale.status).toBe(409);
  });
});

describe('releases', () => {
  const readSnapshot = async (path: string) => {
    const res = await request(app).get(`${L}/tracks/js/releases/${path}`);
    return { res, body: JSON.parse(res.text) as LearningReleaseSnapshot };
  };

  it('publishes published items only, stores the snapshot once, and rebuilds the site', async () => {
    await createItem({ status: 'published', problem: '  indented\n' });
    await createItem({ key: 'core/debounce', title: 'Debounce', status: 'draft' });
    await createItem({
      key: 'patterns/EventEmitter',
      title: 'Emitter',
      group: 'patterns',
      status: 'published',
    });

    expect((await request(app).get(`${L}/tracks/js/releases/current`)).status).toBe(404);

    const preview = await request(app).get(`${L}/tracks/js/releases/preview`).set(editor);
    expect(preview.body).toMatchObject({
      basedOn: null,
      itemCount: 2,
      changes: { added: ['core/throttle', 'patterns/EventEmitter'], removed: [], changed: [] },
    });

    const res = await request(app)
      .post(`${L}/tracks/js/releases`)
      .set(editor)
      .send({ notes: 'First import', trackVersion: preview.body.trackVersion });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.rebuild).toBe('dispatched');
    expect(res.body.release).toMatchObject({
      number: 1,
      itemCount: 2,
      current: true,
      createdBy: 'editor@example.com',
      objectKey: 'learning/js/releases/1.json',
    });
    expect(rebuilds).toEqual([{ track: 'js', release: 1, reason: 'release' }]);
    expect([...store.objects.keys()]).toEqual(['learning/js/releases/1.json']);

    const { res: current, body } = await readSnapshot('current');
    expect(current.status).toBe(200);
    expect(current.headers.etag).toBe(`"${res.body.release.checksum}"`);
    expect(body.groups.map((g) => [g.key, g.items.map((i) => i.key)])).toEqual([
      ['core', ['core/throttle']],
      ['patterns', ['patterns/EventEmitter']],
    ]);
    expect(body.groups[0]!.items[0]).not.toHaveProperty('status');
    expect(body.groups[0]!.items[0]!.problem).toBe('  indented\n');
    expect(body.groups[0]!.items[0]!.sections[1]).toEqual({
      title: '1. Pitch',
      body: 'Limit calls.\n',
    });
    expect((await request(app).get(`${L}/tracks`)).body[0].currentRelease).toBe(1);
  });

  it('records what changed, refuses an empty release, and rolls back', async () => {
    const item = await createItem({ status: 'published' });
    await request(app).post(`${L}/tracks/js/releases`).set(editor).send({}).expect(201);

    const again = await request(app).post(`${L}/tracks/js/releases`).set(editor).send({});
    expect(again.status).toBe(422);
    expect(again.body.error).toBe('NOTHING_TO_RELEASE');

    await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, title: 'Throttle v2' })
      .expect(200);
    await request(app)
      .post(`${L}/items/${item.id}/edits/apply`)
      .set(editor)
      .send({ version: 2 })
      .expect(200);
    const second = await request(app).post(`${L}/tracks/js/releases`).set(editor).send({});
    expect(second.status).toBe(201);
    expect(second.body.release.changes).toEqual({
      added: [],
      removed: [],
      changed: ['core/throttle'],
      groups: false,
    });
    expect((await readSnapshot('current')).body.groups[0]!.items[0]!.title).toBe('Throttle v2');

    const back = await request(app).post(`${L}/tracks/js/releases/1/rollback`).set(editor).send({});
    expect(back.status).toBe(200);
    expect(back.body.release).toMatchObject({ number: 1, current: true });
    expect(rebuilds.at(-1)).toEqual({ track: 'js', release: 1, reason: 'rollback' });
    expect((await readSnapshot('current')).body.groups[0]!.items[0]!.title).toBe('Throttle');
    expect((await readSnapshot('2')).body.groups[0]!.items[0]!.title).toBe('Throttle v2');

    const history = await request(app).get(`${L}/tracks/js/releases`).set(editor);
    expect(
      history.body.map((r: { number: number; current: boolean }) => [r.number, r.current])
    ).toEqual([
      [2, false],
      [1, true],
    ]);
    expect(
      (await request(app).post(`${L}/tracks/js/releases/9/rollback`).set(editor).send({})).status
    ).toBe(404);
  });

  it('refuses to publish when items changed after the preview', async () => {
    const item = await createItem({ status: 'published' });
    const { trackVersion } = (await request(app).get(`${L}/tracks/js/releases/preview`).set(editor))
      .body;
    await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, title: 'Edited meanwhile' });
    const res = await request(app)
      .post(`${L}/tracks/js/releases`)
      .set(editor)
      .send({ trackVersion });
    expect(res.status).toBe(409);
    expect(store.objects.size).toBe(0);
  });

  it('publishes nothing when the snapshot cannot be stored', async () => {
    await createItem({ status: 'published' });
    vi.spyOn(store, 'put').mockRejectedValue(new Error('R2 down'));
    const res = await request(app).post(`${L}/tracks/js/releases`).set(editor).send({});
    expect(res.status).toBe(502);
    expect(await LearningRelease.countDocuments()).toBe(0);
    expect((await LearningTrack.findOne({ key: 'js' }))!.currentRelease).toBeNull();
    expect(rebuilds).toEqual([]);
  });

  it('still publishes when the rebuild cannot be requested, and says so', async () => {
    await createItem({ status: 'published' });
    setRebuildDispatcher(async () => 'skipped');
    const res = await request(app).post(`${L}/tracks/js/releases`).set(editor).send({});
    expect(res.status).toBe(201);
    expect(res.body.rebuild).toBe('skipped');
  });

  it('answers 404 for unknown tracks and malformed release numbers', async () => {
    expect((await request(app).get(`${L}/tracks/rust/releases/current`)).status).toBe(404);
    expect((await request(app).get(`${L}/tracks/js/releases/0`)).status).toBe(404);
    expect((await request(app).get(`${L}/tracks/js/releases/1e3`)).status).toBe(404);
  });
});

describe('pending edits of published items', () => {
  const put = (id: string, body: object) =>
    request(app).put(`${L}/items/${id}`).set(editor).send(body);
  const release = () => request(app).post(`${L}/tracks/js/releases`).set(editor).send({});
  const releasedTitle = async () =>
    (
      JSON.parse((await request(app).get(`${L}/tracks/js/releases/current`)).text) as {
        groups: { items: { title: string }[] }[];
      }
    ).groups[0]!.items[0]!.title;

  it('keeps content edits out of releases until applied, and applies the rest now', async () => {
    const item = await createItem({ status: 'published', summary: 'Old summary' });
    await release().expect(201);

    const saved = await put(item.id, {
      version: 1,
      title: 'Half-written title',
      summary: '',
      order: 5,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({
      version: 2,
      title: 'Throttle',
      summary: 'Old summary',
      order: 5,
      pendingEdits: { title: 'Half-written title', summary: null },
      pendingEditsBy: 'editor@example.com',
    });
    expect(saved.body.pendingEditsAt).toEqual(expect.any(String));

    const preview = await request(app).get(`${L}/tracks/js/releases/preview`).set(editor);
    expect(preview.body.pendingEdits).toEqual(['core/throttle']);
    const list = await request(app)
      .get(`${L}/items`)
      .query({ filter: JSON.stringify({ pendingEdits: true }) })
      .set(editor);
    expect(list.body.map((i: { key: string }) => i.key)).toEqual(['core/throttle']);
    expect(list.body[0]).not.toHaveProperty('pendingEdits');

    // Order is not content, so it changed the release; the title did not.
    await release().expect(201);
    expect(await releasedTitle()).toBe('Throttle');

    const applied = await request(app)
      .post(`${L}/items/${item.id}/edits/apply`)
      .set(editor)
      .send({ version: 2 });
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ version: 3, title: 'Half-written title' });
    expect(applied.body.summary).toBeUndefined();
    expect(applied.body).not.toHaveProperty('pendingEdits');
    expect(applied.body).not.toHaveProperty('pendingEditsAt');
    await release().expect(201);
    expect(await releasedTitle()).toBe('Half-written title');

    const again = await request(app)
      .post(`${L}/items/${item.id}/edits/apply`)
      .set(editor)
      .send({ version: 3 });
    expect(again.status).toBe(422);
    expect(again.body.error).toBe('NO_PENDING_EDITS');
  });

  it('drops a pending field saved back to the live value, and discards the rest', async () => {
    const item = await createItem({ status: 'published' });
    await put(item.id, { version: 1, title: 'Draft', tags: ['timing'] }).expect(200);
    const back = await put(item.id, { version: 2, title: 'Throttle' });
    expect(back.body.pendingEdits).toEqual({ tags: ['timing'] });

    expect((await request(app).delete(`${L}/items/${item.id}/edits`).set(editor)).status).toBe(400);
    expect(
      (await request(app).delete(`${L}/items/${item.id}/edits?version=2`).set(editor)).status
    ).toBe(409);
    const discarded = await request(app)
      .delete(`${L}/items/${item.id}/edits?version=3`)
      .set(editor);
    expect(discarded.status).toBe(200);
    expect(discarded.body).toMatchObject({ version: 4, tags: [] });
    expect(discarded.body).not.toHaveProperty('pendingEdits');

    const history = await request(app).get(`${L}/items/${item.id}/revisions`).set(editor);
    expect(history.body[0]).toMatchObject({
      action: 'discard-edits',
      version: 3,
      before: { pendingEdits: { tags: ['timing'] } },
      by: 'editor@example.com',
    });
  });

  it('keeps saving content as pending edits while there are some, whatever the status', async () => {
    const item = await createItem({ status: 'published' });
    await put(item.id, { version: 1, title: 'Older edit' }).expect(200);
    await put(item.id, { version: 2, status: 'draft' }).expect(200);
    const newer = await put(item.id, { version: 3, title: 'Newer text' });
    expect(newer.body).toMatchObject({
      status: 'draft',
      title: 'Throttle',
      pendingEdits: { title: 'Newer text' },
    });
    const applied = await request(app)
      .post(`${L}/items/${item.id}/edits/apply`)
      .set(editor)
      .send({ version: 4 });
    expect(applied.body).toMatchObject({ version: 5, title: 'Newer text' });
  });

  it('saves content of a draft item directly', async () => {
    const item = await createItem({ status: 'draft' });
    const res = await put(item.id, { version: 1, title: 'Renamed', status: 'published' });
    expect(res.body).toMatchObject({ title: 'Renamed', status: 'published' });
    expect(res.body).not.toHaveProperty('pendingEdits');
  });
});

describe('items that need review', () => {
  it('shows an unreviewed done item as in progress until reviewed with CI evidence', async () => {
    const js = await createItem({ status: 'published', progress: 'todo' });
    await LearningItem.updateOne({ _id: js.id }, { $set: { progress: 'done', needsReview: true } });
    const arch = await createItem({
      track: 'architecture',
      key: 'component-design',
      group: 'core',
      status: 'published',
      progress: 'done',
      needsReview: true,
    });

    const preview = await request(app).get(`${L}/tracks/js/releases/preview`).set(editor);
    expect(preview.body.needsReview).toEqual(['core/throttle']);
    const list = await request(app)
      .get(`${L}/items`)
      .query({ filter: JSON.stringify({ needsReview: true }) })
      .set(editor);
    expect(list.body.map((i: { key: string }) => i.key).sort()).toEqual([
      'component-design',
      'core/throttle',
    ]);
    await request(app).post(`${L}/tracks/js/releases`).set(editor).send({}).expect(201);
    const snapshot = JSON.parse((await request(app).get(`${L}/tracks/js/releases/current`)).text);
    expect(snapshot.groups[0].items[0]).toMatchObject({
      key: 'core/throttle',
      progress: 'in_progress',
    });
    expect(snapshot.groups[0].items[0]).not.toHaveProperty('needsReview');

    const refused = await request(app)
      .put(`${L}/items/${js.id}`)
      .set(editor)
      .send({ version: 1, needsReview: false });
    expect(refused.status).toBe(422);
    expect(refused.body.error).toBe('CODE_NOT_VERIFIED');

    await LearningItem.updateOne(
      { _id: js.id },
      {
        $set: {
          codeReport: {
            present: true,
            testsPassing: true,
            commit: 'abc1234',
            ref: 'refs/heads/main',
            reportedAt: new Date(),
          },
        },
      }
    );
    const reviewed = await request(app)
      .put(`${L}/items/${js.id}`)
      .set(editor)
      .send({ version: 1, needsReview: false });
    expect(reviewed.status).toBe(200);
    expect(reviewed.body.needsReview).toBe(false);
    const archReviewed = await request(app)
      .put(`${L}/items/${arch.id}`)
      .set(editor)
      .send({ version: 1, needsReview: false });
    expect(archReviewed.status).toBe(200);
  });
});

describe('item revisions', () => {
  it('keeps the values an edit or a delete replaced, also after the item is gone', async () => {
    const item = await createItem({ summary: 'First' });
    await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, summary: 'Second', progress: 'in_progress' })
      .expect(200);
    await request(app).delete(`${L}/items/${item.id}?version=2`).set(editor).expect(204);

    const res = await request(app).get(`${L}/items/${item.id}/revisions`).set(editor);
    expect(res.status).toBe(200);
    expect(res.body.map((r: { action: string; version: number }) => [r.action, r.version])).toEqual(
      [
        ['delete', 2],
        ['update', 1],
      ]
    );
    expect(res.body[1].before).toEqual({ summary: 'First', progress: 'todo' });
    expect(res.body[0].before).toMatchObject({ key: 'core/throttle', summary: 'Second' });
    expect(res.body[0].before).not.toHaveProperty('_id');
  });

  it('removes the revision of a save that lost the version check', async () => {
    const item = await createItem();
    // Another save lands between this save's read and its conditional write.
    vi.spyOn(LearningItem, 'findOneAndUpdate').mockImplementationOnce((() => ({
      lean: async () => {
        await LearningItem.updateOne({ _id: item.id }, { $inc: { version: 1 } });
        return null;
      },
    })) as never);
    const res = await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, title: 'Lost race' });
    expect(res.status).toBe(409);
    expect(await LearningItemRevision.countDocuments({ item: item.id })).toBe(0);
  });

  it('stops the edit when its revision cannot be kept', async () => {
    const item = await createItem();
    vi.spyOn(LearningItemRevision, 'create').mockRejectedValueOnce(new Error('disk full'));
    const res = await request(app)
      .put(`${L}/items/${item.id}`)
      .set(editor)
      .send({ version: 1, title: 'Lost?' });
    expect(res.status).toBe(500);
    expect((await LearningItem.findById(item.id))!.title).toBe('Throttle');
  });
});

describe('CI code report (GitHub OIDC)', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

  beforeEach(() => {
    setSigningKeyProvider(async (kid) =>
      kid === 'k1' ? publicKey : kid === 'k2' ? other.publicKey : null
    );
  });

  const claims = (over: Record<string, unknown> = {}) => ({
    iss: LEARNING_OIDC.ISSUER,
    aud: LEARNING_OIDC.DEFAULT_AUDIENCE,
    repository: 'RohanGau/js-fundamentals',
    ref: 'refs/heads/main',
    sha: 'f00dbabe1234567',
    ...over,
  });
  const sign = (over: Record<string, unknown> = {}, opts: jwt.SignOptions = {}) =>
    jwt.sign(claims(over), privateKey, {
      algorithm: 'RS256',
      keyid: 'k1',
      expiresIn: '5m',
      ...opts,
    });
  const report = (token: string | null, body: object = { commit: 'f00dbab', units: [] }) => {
    const req = request(app).post(`${L}/ci/code-report`);
    return (token ? req.set(bearer(token)) : req).send(body);
  };

  it('records which folders exist and pass, and lists the rest', async () => {
    const a = await createItem();
    const b = await createItem({ key: 'core/debounce' });
    const res = await report(sign(), {
      commit: 'f00dbab',
      units: [
        { key: 'core/throttle', testsPassing: true },
        { key: 'core/new-thing', testsPassing: true },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({
      track: 'js',
      updated: 2,
      missing: ['core/debounce'],
      unknown: ['core/new-thing'],
    });
    expect((await LearningItem.findById(a.id))!.codeReport).toMatchObject({
      present: true,
      testsPassing: true,
      commit: 'f00dbabe1234567',
      ref: 'refs/heads/main',
    });
    expect((await LearningItem.findById(b.id))!.codeReport).toMatchObject({
      present: false,
      testsPassing: false,
    });
    // CI state does not change the editing version.
    expect((await LearningItem.findById(a.id))!.version).toBe(1);

    const done = await request(app)
      .put(`${L}/items/${a.id}`)
      .set(editor)
      .send({ version: 1, progress: 'done' });
    expect(done.status).toBe(200);

    await vi.waitFor(async () =>
      expect(await AuditLog.findOne({ path: `${L}/ci/code-report` }).lean()).toMatchObject({
        actor: { id: 'github-actions:RohanGau/js-fundamentals', username: 'refs/heads/main' },
        changedFields: ['commit', 'units'],
      })
    );
  });

  it.each([
    ['no token', () => null, 401],
    ['an Operator access token', () => 'operator', 401],
    ['a wrong audience', () => sign({ aud: 'https://example.com' }), 401],
    ['a wrong issuer', () => sign({ iss: 'https://evil.example.com' }), 401],
    ['an expired token', () => sign({}, { expiresIn: -60 }), 401],
    ['an unknown signing key', () => sign({}, { keyid: 'k9' }), 401],
    ['a signature by another key', () => sign({}, { keyid: 'k2' }), 401],
    [
      'an HS256 token',
      () => jwt.sign(claims(), 'secret', { algorithm: 'HS256', keyid: 'k1' }),
      401,
    ],
    ['a repository that may not report', () => sign({ repository: 'someone/fork' }), 403],
    [
      'the architecture repo (no code)',
      () => sign({ repository: 'RohanGau/frontend-architecture-lab' }),
      403,
    ],
    ['a feature branch', () => sign({ ref: 'refs/heads/feature/x' }), 403],
    ['a pull request ref', () => sign({ ref: 'refs/pull/1/merge' }), 403],
  ] as const)('refuses %s', async (_name, token, status) => {
    await createItem();
    const t = token();
    const res = await report(t === 'operator' ? editor.Authorization!.slice('Bearer '.length) : t);
    expect(res.status).toBe(status);
    expect((await LearningItem.findOne({ key: 'core/throttle' }))!.codeReport).toBeUndefined();
  });

  it('reports for the dsa track from the dsa repo only', async () => {
    const res = await report(
      sign({ repository: 'RohanGau/data-structure-and-algorithm', ref: 'refs/heads/develop' })
    );
    expect(res.status).toBe(200);
    expect(res.body.track).toBe('dsa');
  });
});

describe('githubJwksProvider', () => {
  it('turns published JWKs into keys and refetches no more than once a minute for an unknown kid', async () => {
    const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'gh1', alg: 'RS256', use: 'sig' };
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })
    );
    const provider = githubJwksProvider('https://jwks.test', fetchImpl as unknown as typeof fetch);

    const key = await provider('gh1');
    expect(key?.export({ format: 'jwk' })).toMatchObject({ n: jwk.n, e: jwk.e });
    expect(await provider('unknown')).toBeNull();
    expect(await provider('gh1')).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
