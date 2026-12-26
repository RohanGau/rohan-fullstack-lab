import { API_PATHS, LEARNING_CONTENT_FIELDS, LEARNING_ERRORS } from '@fullstack-lab/constants';
import type {
  LearningItemDto,
  LearningItemRevisionDto,
  LearningReleaseDto,
  LearningReorderInput,
  LearningTrackDto,
  LearningTrackKey,
} from '@fullstack-lab/types';
import { http, HttpResponse } from 'msw';
import { API_URL, server } from './server';

const BASE = `${API_URL}${API_PATHS.LEARNING}`;
const STAMP = '2026-02-01T10:00:00.000Z';

export const TWO_SUM_PROBLEM =
  'Given nums and target:\n\n    nums = [2, 7]\n      ^  ^\n  return [0, 1]\n';

function makeTracks(): LearningTrackDto[] {
  const track = (
    key: LearningTrackKey,
    title: string,
    groups: { key: string; title: string }[],
    release: number | null
  ): LearningTrackDto => ({
    id: `track-${key}`,
    key,
    title,
    description: `${title} track`,
    repository: 'rohan/lab',
    groups,
    currentRelease: release,
    latestRelease: release ?? 0,
    version: 7,
    updatedAt: STAMP,
  });
  return [
    track(
      'js',
      'JavaScript',
      [
        { key: 'core', title: 'Core' },
        { key: 'async', title: 'Async' },
      ],
      2
    ),
    track('dsa', 'DSA', [{ key: 'arrays', title: 'Arrays' }], null),
    track('architecture', 'Architecture', [{ key: 'browser', title: 'Browser' }], null),
  ];
}

function makeItems(): LearningItemDto[] {
  const item = (
    fields: Partial<LearningItemDto> &
      Pick<LearningItemDto, 'id' | 'track' | 'key' | 'title' | 'group'>
  ): LearningItemDto => ({
    order: 0,
    tags: [],
    sections: [],
    progress: 'todo',
    status: 'draft',
    needsReview: false,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...fields,
  });
  return [
    item({
      id: 'js-debounce',
      track: 'js',
      key: 'core/debounce',
      title: 'Debounce',
      group: 'core',
      status: 'published',
      progress: 'in_progress',
      version: 3,
      summary: 'Delay a call until input settles',
      sections: [
        { title: '', body: '# Debounce\n\n' },
        { title: 'Approach', body: 'Reset a timer on every call.\n' },
      ],
      codeReport: {
        present: true,
        testsPassing: true,
        commit: 'abc1234',
        ref: 'refs/heads/main',
        reportedAt: STAMP,
      },
    }),
    item({
      id: 'js-throttle',
      track: 'js',
      key: 'core/throttle',
      title: 'Throttle',
      group: 'core',
      order: 1,
    }),
    item({
      id: 'js-retry',
      track: 'js',
      key: 'async/retry',
      title: 'Retry with backoff',
      group: 'async',
      progress: 'done',
      status: 'published',
      version: 2,
      pendingEdits: { title: 'Retry with jitter', summary: null },
      pendingEditsAt: STAMP,
      pendingEditsBy: 'Ada Lovelace',
      summary: 'Exponential backoff',
    }),
    item({
      id: 'dsa-anagram',
      track: 'dsa',
      key: 'arrays/anagram',
      title: 'Valid Anagram',
      group: 'arrays',
      order: 1,
      progress: 'done',
      status: 'published',
      needsReview: true,
    }),
    item({
      id: 'dsa-two-sum',
      track: 'dsa',
      key: 'arrays/two-sum',
      title: 'Two Sum',
      group: 'arrays',
      version: 4,
      difficulty: 'easy',
      complexity: { time: 'O(n)', space: 'O(n)' },
      problem: TWO_SUM_PROBLEM,
      sections: [
        { title: '', body: '# Two Sum\n\n' },
        { title: 'Approach', body: 'Use a hash map.\n' },
      ],
      codeReport: {
        present: true,
        testsPassing: false,
        commit: 'def5678',
        ref: 'refs/heads/main',
        reportedAt: STAMP,
      },
    }),
    item({
      id: 'arch-rendering',
      track: 'architecture',
      key: 'browser/rendering',
      title: 'Rendering pipeline',
      group: 'browser',
      livesIn: 'notes/browser.md',
      curriculum: {
        heading: 'Module 1: Browser Internals',
        source: 'section',
        overview: 'How pixels reach the screen.',
        glossary: [{ term: 'Reflow', definition: 'Recomputing layout.' }],
        subTopics: [{ title: 'Paint', detail: 'Rasterising layers.' }],
        practiceSteps: [{ title: 'Step 1', detail: 'Profile a page.', evidence: [], done: false }],
      },
    }),
  ];
}

function makeReleases(): LearningReleaseDto[] {
  const release = (number: number, current: boolean): LearningReleaseDto => ({
    id: `release-js-${number}`,
    track: 'js',
    number,
    objectKey: `learning/js/${number}.json`,
    checksum: `sum-${number}`,
    itemCount: number,
    changes: { added: [], removed: [], changed: [], groups: false },
    createdBy: 'operator@example.com',
    createdAt: STAMP,
    current,
  });
  return [release(2, true), release(1, false)];
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  return header?.startsWith('Bearer ') ? header.slice(7) : null;
}

const json = (body: unknown, status = 200) => HttpResponse.json(body as object, { status });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  json({ error, message: `${error} (fake)`, ...extra }, status);

const LIST_OMITS = ['sections', 'curriculum', 'problem', 'pendingEdits'] as const;
const OPTIONAL_TEXT = ['summary', 'problem', 'livesIn'];
const CONTENT = new Set<string>(LEARNING_CONTENT_FIELDS);

/** As the API compares values: unset, null and an empty optional text are all null. */
const normalize = (field: string, value: unknown) =>
  value === undefined || value === null || (value === '' && OPTIONAL_TEXT.includes(field))
    ? null
    : (JSON.parse(JSON.stringify(value)) as unknown);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const codeVerified = (item: LearningItemDto) =>
  item.track === 'architecture' ||
  Boolean(item.codeReport?.present && item.codeReport.testsPassing);

type Fields = Record<string, unknown>;

/** Writes `fields` onto the item; null removes an optional field. */
function assign(item: LearningItemDto, fields: Fields) {
  for (const [field, value] of Object.entries(fields)) {
    if (normalize(field, value) === null) delete (item as unknown as Fields)[field];
    else (item as unknown as Fields)[field] = value;
  }
}

function dropPending(item: LearningItemDto) {
  delete item.pendingEdits;
  delete item.pendingEditsAt;
  delete item.pendingEditsBy;
}

/** In-memory learning API: tracks, items, order and releases with version checks. */
export function fakeLearningApi(auth?: { acceptsAccessToken(token: string): boolean }) {
  const tracks = makeTracks();
  let items = makeItems();
  const releases = makeReleases();
  const changedKeys = new Set<string>(['async/retry']);
  const revisions: LearningItemRevisionDto[] = [
    {
      id: 'rev-2',
      itemId: 'js-retry',
      track: 'js',
      key: 'async/retry',
      action: 'update',
      version: 1,
      before: { summary: '<img src=x onerror=alert(1)> old', tags: ['async'] },
      by: 'Ada Lovelace',
      at: STAMP,
    },
    {
      id: 'rev-1',
      itemId: 'js-retry',
      track: 'js',
      key: 'async/retry',
      action: 'import',
      version: 0,
      before: {},
      by: 'import',
      at: STAMP,
    },
  ];
  const revise = (
    item: LearningItemDto,
    action: LearningItemRevisionDto['action'],
    before: Fields
  ) =>
    revisions.unshift({
      id: `rev-${revisions.length + 1}`,
      itemId: item.id,
      track: item.track,
      key: item.key,
      action,
      version: item.version,
      before,
      by: 'Operator Test',
      at: STAMP,
    });
  let counter = 0;
  const calls: { method: string; path: string; body?: unknown }[] = [];

  const findTrack = (key: unknown) => tracks.find((t) => t.key === key);
  const bump = (track: LearningTrackDto) => {
    track.version += 1;
  };

  async function record(request: Request): Promise<unknown> {
    const url = new URL(request.url);
    const body =
      request.method === 'GET' || request.method === 'DELETE'
        ? undefined
        : await request.json().catch(() => undefined);
    calls.push({ method: request.method, path: `${url.pathname}${url.search}`, body });
    return body;
  }

  function denied(request: Request): Response | null {
    if (!auth) return null;
    const token = bearerToken(request);
    return token && auth.acceptsAccessToken(token) ? null : json({ message: 'Unauthorized' }, 401);
  }

  const published = (track: LearningTrackDto) =>
    items.filter((i) => i.track === track.key && i.status === 'published');

  /** The item, or the 409/422 answer to an edits request on it. */
  function editsTarget(id: unknown, version: number): LearningItemDto | Response {
    const item = items.find((i) => i.id === id);
    if (!item) return fail(404, 'NOT_FOUND');
    if (version !== item.version) {
      return fail(409, LEARNING_ERRORS.VERSION_CONFLICT, { currentVersion: item.version });
    }
    return item.pendingEdits ? item : fail(422, LEARNING_ERRORS.NO_PENDING_EDITS);
  }

  function preview(track: LearningTrackDto) {
    const keys = [...changedKeys].filter((k) =>
      items.some((i) => i.track === track.key && i.key === k)
    );
    return {
      track: track.key,
      basedOn: track.currentRelease,
      trackVersion: track.version,
      itemCount: items.filter((i) => i.track === track.key && i.status === 'published').length,
      changes: { added: [], removed: [], changed: keys, groups: false },
      pendingEdits: published(track)
        .filter((i) => i.pendingEdits)
        .map((i) => i.key),
      needsReview: published(track)
        .filter((i) => i.needsReview)
        .map((i) => i.key),
    };
  }

  server.use(
    http.get(`${BASE}/tracks/:track`, async ({ request, params }) => {
      await record(request);
      const track = findTrack(params.track);
      return denied(request) ?? (track ? json(track) : fail(404, 'NOT_FOUND'));
    }),

    http.put(`${BASE}/tracks/:track/order`, async ({ request, params }) => {
      const body = (await record(request)) as LearningReorderInput;
      const refused = denied(request);
      if (refused) return refused;
      const track = findTrack(params.track)!;
      if (body.version !== track.version) {
        return fail(409, LEARNING_ERRORS.VERSION_CONFLICT, { currentVersion: track.version });
      }
      const sent = body.groups.flatMap((g) => g.items);
      const own = items.filter((i) => i.track === track.key).map((i) => i.id);
      const duplicates = sent.filter((id, index) => sent.indexOf(id) !== index);
      const unknown = sent.filter((id) => !own.includes(id));
      const missing = own.filter((id) => !sent.includes(id));
      if (duplicates.length || unknown.length || missing.length) {
        return fail(422, LEARNING_ERRORS.ORDER_MISMATCH, { duplicates, unknown, missing });
      }
      let moved = 0;
      for (const group of body.groups) {
        group.items.forEach((id, order) => {
          const item = items.find((i) => i.id === id)!;
          if (item.group !== group.key || item.order !== order) moved += 1;
          Object.assign(item, { group: group.key, order });
        });
      }
      track.groups = body.groups.map(({ key, title }) => ({ key, title }));
      bump(track);
      return json({ track, moved });
    }),

    http.get(`${BASE}/tracks/:track/releases/preview`, async ({ request, params }) => {
      await record(request);
      return denied(request) ?? json(preview(findTrack(params.track)!));
    }),

    http.get(`${BASE}/tracks/:track/releases`, async ({ request, params }) => {
      await record(request);
      return denied(request) ?? json(releases.filter((r) => r.track === params.track));
    }),

    http.post(`${BASE}/tracks/:track/releases`, async ({ request, params }) => {
      const body = (await record(request)) as { notes?: string; trackVersion?: number };
      const refused = denied(request);
      if (refused) return refused;
      const track = findTrack(params.track)!;
      if (body.trackVersion !== undefined && body.trackVersion !== track.version) {
        return fail(409, LEARNING_ERRORS.VERSION_CONFLICT, { currentVersion: track.version });
      }
      const { changes, itemCount } = preview(track);
      if (!changes.changed.length) return fail(422, LEARNING_ERRORS.NOTHING_TO_RELEASE);
      const number = track.latestRelease + 1;
      releases.forEach((r) => {
        if (r.track === track.key) r.current = false;
      });
      const release: LearningReleaseDto = {
        ...releases[0]!,
        id: `release-${track.key}-${number}`,
        track: track.key,
        number,
        itemCount,
        changes,
        notes: body.notes,
        current: true,
      };
      releases.unshift(release);
      Object.assign(track, { currentRelease: number, latestRelease: number });
      changedKeys.clear();
      return json({ release, rebuild: 'skipped' }, 201);
    }),

    http.post(`${BASE}/tracks/:track/releases/:number/rollback`, async ({ request, params }) => {
      await record(request);
      const refused = denied(request);
      if (refused) return refused;
      const target = releases.find(
        (r) => r.track === params.track && r.number === Number(params.number)
      );
      if (!target) return fail(404, 'NOT_FOUND');
      releases.forEach((r) => {
        if (r.track === target.track) r.current = r === target;
      });
      findTrack(params.track)!.currentRelease = target.number;
      return json({ release: target, rebuild: 'dispatched' });
    }),

    http.get(`${BASE}/items`, async ({ request }) => {
      await record(request);
      const refused = denied(request);
      if (refused) return refused;
      const url = new URL(request.url);
      const filter = JSON.parse(url.searchParams.get('filter') ?? '{}') as Record<string, string>;
      const [start, end] = JSON.parse(url.searchParams.get('range') ?? '[0,99]') as [
        number,
        number,
      ];
      const sort = url.searchParams.get('sort');
      const matching = items.filter(
        (i) =>
          (['track', 'group', 'progress', 'status'] as const).every(
            (field) => filter[field] === undefined || i[field] === filter[field]
          ) &&
          (filter.needsReview === undefined ||
            Boolean(i.needsReview) === (String(filter.needsReview) === 'true')) &&
          (filter.pendingEdits === undefined ||
            Boolean(i.pendingEdits) === (String(filter.pendingEdits) === 'true')) &&
          (!filter.q || `${i.title} ${i.key}`.toLowerCase().includes(filter.q.toLowerCase()))
      );
      if (sort) {
        const [field, dir] = JSON.parse(sort) as [keyof LearningItemDto, 'ASC' | 'DESC'];
        matching.sort(
          (a, b) => String(a[field]).localeCompare(String(b[field])) * (dir === 'DESC' ? -1 : 1)
        );
      } else {
        matching.sort(
          (a, b) =>
            a.track.localeCompare(b.track) || a.group.localeCompare(b.group) || a.order - b.order
        );
      }
      const rows = matching.slice(start, end + 1).map((i) => {
        const row: Partial<LearningItemDto> = { ...i };
        for (const field of LIST_OMITS) delete row[field];
        return row;
      });
      return HttpResponse.json(rows, { headers: { 'X-Total-Count': String(matching.length) } });
    }),

    http.post(`${BASE}/items`, async ({ request }) => {
      const body = (await record(request)) as Partial<LearningItemDto>;
      const refused = denied(request);
      if (refused) return refused;
      const track = findTrack(body.track);
      if (!track?.groups.some((g) => g.key === body.group)) {
        return fail(422, LEARNING_ERRORS.UNKNOWN_GROUP);
      }
      if (items.some((i) => i.track === body.track && i.key === body.key)) {
        return fail(409, LEARNING_ERRORS.DUPLICATE_KEY);
      }
      counter += 1;
      const created = {
        order: 0,
        tags: [],
        sections: [],
        progress: 'todo',
        status: 'draft',
        ...body,
        id: `created-${counter}`,
        version: 1,
        createdAt: STAMP,
        updatedAt: STAMP,
      } as LearningItemDto;
      items.push(created);
      bump(track);
      return json(created, 201);
    }),

    http.get(`${BASE}/items/:id`, async ({ request, params }) => {
      await record(request);
      const item = items.find((i) => i.id === params.id);
      return denied(request) ?? (item ? json(item) : fail(404, 'NOT_FOUND'));
    }),

    http.put(`${BASE}/items/:id`, async ({ request, params }) => {
      const body = (await record(request)) as Record<string, unknown> & { version: number };
      const refused = denied(request);
      if (refused) return refused;
      const item = items.find((i) => i.id === params.id);
      if (!item) return fail(404, 'NOT_FOUND');
      if (body.version !== item.version) {
        return fail(409, LEARNING_ERRORS.VERSION_CONFLICT, { currentVersion: item.version });
      }
      const track = findTrack(item.track)!;
      if (typeof body.group === 'string' && !track.groups.some((g) => g.key === body.group)) {
        return fail(422, LEARNING_ERRORS.UNKNOWN_GROUP);
      }
      const verdict = { codeReport: item.codeReport ?? null };
      if (body.progress === 'done' && item.progress !== 'done' && !codeVerified(item)) {
        return fail(422, LEARNING_ERRORS.CODE_NOT_VERIFIED, verdict);
      }
      const reviewedDone =
        body.needsReview === false &&
        item.needsReview &&
        (body.progress ?? item.progress) === 'done';
      if (reviewedDone && !codeVerified(item)) {
        return fail(422, LEARNING_ERRORS.CODE_NOT_VERIFIED, verdict);
      }
      const fields: Fields = { ...body };
      delete fields.version;
      const content: Fields = {};
      const rest: Fields = {};
      // Like the API: content waits as pending edits on a published item or one that has some.
      const holdContent = item.status === 'published' || Boolean(item.pendingEdits);
      for (const [field, value] of Object.entries(fields)) {
        (holdContent && CONTENT.has(field) ? content : rest)[field] = value;
      }
      const before: Fields = {};
      for (const [field, value] of Object.entries(rest)) {
        const old = normalize(field, (item as unknown as Fields)[field]);
        if (!same(old, normalize(field, value))) before[field] = old;
      }
      if (Object.keys(content).length) {
        const pending: Fields = { ...(item.pendingEdits ?? {}) };
        for (const [field, value] of Object.entries(content)) {
          const wanted = normalize(field, value);
          if (same(wanted, normalize(field, (item as unknown as Fields)[field]))) {
            delete pending[field];
          } else pending[field] = wanted;
        }
        if (!same(pending, item.pendingEdits ?? {})) {
          before.pendingEdits = item.pendingEdits ?? null;
          if (Object.keys(pending).length) {
            Object.assign(item, {
              pendingEdits: pending,
              pendingEditsAt: STAMP,
              pendingEditsBy: 'Operator Test',
            });
          } else dropPending(item);
        }
      }
      revise(item, 'update', before);
      assign(item, rest);
      if (Object.keys(rest).length) changedKeys.add(item.key);
      item.version += 1;
      bump(track);
      return json(item);
    }),

    http.post(`${BASE}/items/:id/edits/apply`, async ({ request, params }) => {
      const body = (await record(request)) as { version: number };
      const target = denied(request) ?? editsTarget(params.id, body.version);
      if (target instanceof Response) return target;
      const edits = target.pendingEdits!;
      revise(
        target,
        'apply-edits',
        Object.fromEntries(
          Object.keys(edits).map((f) => [f, normalize(f, (target as unknown as Fields)[f])])
        )
      );
      assign(target, edits);
      dropPending(target);
      target.version += 1;
      changedKeys.add(target.key);
      bump(findTrack(target.track)!);
      return json(target);
    }),

    http.delete(`${BASE}/items/:id/edits`, async ({ request, params }) => {
      await record(request);
      const raw = new URL(request.url).searchParams.get('version');
      if (raw === null) return denied(request) ?? fail(400, 'INVALID_VERSION');
      const target = denied(request) ?? editsTarget(params.id, Number(raw));
      if (target instanceof Response) return target;
      revise(target, 'discard-edits', { pendingEdits: target.pendingEdits });
      dropPending(target);
      target.version += 1;
      bump(findTrack(target.track)!);
      return json(target);
    }),

    http.get(`${BASE}/items/:id/revisions`, async ({ request, params }) => {
      await record(request);
      return denied(request) ?? json(revisions.filter((r) => r.itemId === params.id).slice(0, 50));
    }),

    http.delete(`${BASE}/items/:id`, async ({ request, params }) => {
      await record(request);
      const refused = denied(request);
      if (refused) return refused;
      const item = items.find((i) => i.id === params.id);
      if (!item) return fail(404, 'NOT_FOUND');
      const version = Number(new URL(request.url).searchParams.get('version'));
      if (version !== item.version) {
        return fail(409, LEARNING_ERRORS.VERSION_CONFLICT, { currentVersion: item.version });
      }
      items = items.filter((i) => i !== item);
      bump(findTrack(item.track)!);
      return new HttpResponse(null, { status: 204 });
    })
  );

  return {
    calls,
    /** Requests matching a method and a path prefix under the learning API. */
    callsTo: (method: string, path: string) =>
      calls.filter((c) => c.method === method && c.path.startsWith(`${API_PATHS.LEARNING}${path}`)),
    item: (id: string) => items.find((i) => i.id === id),
    track: (key: LearningTrackKey) => findTrack(key)!,
    /** Simulates another Operator saving the item in between. */
    bumpItem(id: string) {
      const item = items.find((i) => i.id === id)!;
      item.version += 1;
      item.title = `${item.title} (theirs)`;
    },
    /** Simulates another change to the track (order or items) after a load or preview. */
    bumpTrack: (key: LearningTrackKey) => bump(findTrack(key)!),
  };
}
