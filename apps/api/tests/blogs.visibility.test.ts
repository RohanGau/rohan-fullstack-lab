/**
 * Draft and archived blog posts are for Operators who can edit blogs. Everyone else,
 * signed in or not, only ever sees published posts, whatever filter they send.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { LIST_MAX_PAGE_SIZE } from '@fullstack-lab/constants';
import { serveTestApp } from './helpers/app';
import { clearTestDb, startTestDb, stopTestDb } from './helpers/db';
import { bearer, operatorWithToken } from './helpers/operators';
import Blog from '../src/models/Blog';
import { bootstrapAccessControl } from '../src/services/accessControlBootstrap';
import { cache } from '../src/lib/cache';
import { parseListParams } from '../src/lib/http';

const app = serveTestApp();
const API = '/api/v1';

const post = (n: number, status: 'draft' | 'published' | 'archived') => ({
  title: `Post number ${n}`,
  slug: `post-${n}`,
  content: 'Some sufficiently long content body',
  author: 'Rohan',
  status,
});

let ids: Record<'published' | 'draft' | 'archived', string>;

beforeAll(startTestDb, 60000);
afterAll(stopTestDb);

beforeEach(async () => {
  await clearTestDb();
  await bootstrapAccessControl();
  const [published, draft, archived] = await Blog.insertMany([
    post(1, 'published'),
    post(2, 'draft'),
    post(3, 'archived'),
  ]);
  ids = { published: published!.id, draft: draft!.id, archived: archived!.id };
});

afterEach(() => vi.restoreAllMocks());

const statuses = (body: { status: string }[]) => body.map((b) => b.status).sort();

describe('GET /blogs', () => {
  it('gives anonymous callers published posts only, even when they ask for drafts', async () => {
    const all = await request(app).get(`${API}/blogs`);
    expect(statuses(all.body)).toEqual(['published']);
    expect(all.headers['x-total-count']).toBe('1');

    const drafts = await request(app)
      .get(`${API}/blogs`)
      .query({ filter: JSON.stringify({ status: 'draft' }) });
    expect(drafts.status).toBe(200);
    expect(drafts.body).toEqual([]);
  });

  it('gives a signed-in Operator without a blog permission published posts only', async () => {
    const { token } = await operatorWithToken('viewer@example.com', ['viewer']);
    const res = await request(app).get(`${API}/blogs`).set(bearer(token));
    expect(statuses(res.body)).toEqual(['published']);
  });

  it('treats an invalid token as anonymous instead of failing the read', async () => {
    const res = await request(app).get(`${API}/blogs`).set(bearer('not-a-jwt'));
    expect(res.status).toBe(200);
    expect(statuses(res.body)).toEqual(['published']);
  });

  it('gives an Operator who can edit blogs every status', async () => {
    const { token } = await operatorWithToken('editor@example.com', ['content_manager']);
    const res = await request(app).get(`${API}/blogs`).set(bearer(token));
    expect(statuses(res.body)).toEqual(['archived', 'draft', 'published']);
  });

  it('never serves an Operator-only page from the cache to an anonymous caller', async () => {
    const store = new Map<string, unknown>();
    vi.spyOn(cache, 'getVersionNS').mockResolvedValue(1);
    vi.spyOn(cache, 'get').mockImplementation(
      async (key: string) => (store.get(key) as any) ?? null
    );
    vi.spyOn(cache, 'set').mockImplementation(async (key: string, value: unknown) => {
      store.set(key, value);
    });

    const { token } = await operatorWithToken('editor@example.com', ['content_manager']);
    const operatorPage = await request(app).get(`${API}/blogs`).set(bearer(token));
    expect(operatorPage.body).toHaveLength(3);
    expect(store.size).toBe(1);

    const anonymousPage = await request(app).get(`${API}/blogs`);
    expect(statuses(anonymousPage.body)).toEqual(['published']);
  });
});

describe('GET /blogs/:id', () => {
  it.each(['draft', 'archived'] as const)(
    'answers 404 to anonymous callers for a %s post',
    async (status) => {
      const res = await request(app).get(`${API}/blogs/${ids[status]}`);
      expect(res.status).toBe(404);
    }
  );

  it('serves a published post to anyone', async () => {
    const res = await request(app).get(`${API}/blogs/${ids.published}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('published');
  });

  it('serves a draft to an Operator who can edit blogs', async () => {
    const { token } = await operatorWithToken('editor@example.com', ['content_manager']);
    const res = await request(app).get(`${API}/blogs/${ids.draft}`).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('draft');
  });

  it('does not reveal a cached draft to an anonymous caller', async () => {
    const store = new Map<string, unknown>();
    vi.spyOn(cache, 'getVersionNS').mockResolvedValue(1);
    vi.spyOn(cache, 'get').mockImplementation(
      async (key: string) => (store.get(key) as any) ?? null
    );
    vi.spyOn(cache, 'set').mockImplementation(async (key: string, value: unknown) => {
      store.set(key, value);
    });
    const { token } = await operatorWithToken('editor@example.com', ['content_manager']);
    await request(app).get(`${API}/blogs/${ids.draft}`).set(bearer(token)).expect(200);

    const res = await request(app).get(`${API}/blogs/${ids.draft}`);
    expect(res.status).toBe(404);
  });
});

describe('list page size', () => {
  it(`returns at most ${LIST_MAX_PAGE_SIZE} rows whatever range is asked for`, async () => {
    await Blog.insertMany(
      Array.from({ length: LIST_MAX_PAGE_SIZE + 5 }, (_, i) => post(100 + i, 'published'))
    );
    const res = await request(app)
      .get(`${API}/blogs`)
      .query({ range: JSON.stringify([0, 9999]) });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(LIST_MAX_PAGE_SIZE);
    expect(res.headers['x-total-count']).toBe(String(LIST_MAX_PAGE_SIZE + 6));
  });

  it.each([
    ['a reversed range', [5, 0]],
    ['an empty range', [3, 2]],
    ['non-numbers', ['a', 'b']],
  ])('never turns %s into an unlimited read', (_name, range) => {
    const { limit } = parseListParams({ range: JSON.stringify(range) });
    expect(limit).toBeGreaterThanOrEqual(1);
    expect(limit).toBeLessThanOrEqual(LIST_MAX_PAGE_SIZE);
  });

  it('caps the legacy _start/_end form too', () => {
    expect(parseListParams({ _start: '0', _end: '5000' }).limit).toBe(LIST_MAX_PAGE_SIZE);
  });
});
