import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handle } from './index';
import { resolveUpstream, ROUTES } from './routes';

describe('resolveUpstream', () => {
  it.each([
    ['https://rohangautam.dev/admin', 'https://rohan-admin-panel.pages.dev/admin'],
    ['https://rohangautam.dev/admin/', 'https://rohan-admin-panel.pages.dev/admin/'],
    [
      'https://rohangautam.dev/admin/blogs/1?tab=seo',
      'https://rohan-admin-panel.pages.dev/admin/blogs/1?tab=seo',
    ],
    [
      'https://stage.rohangautam.dev/admin/assets/index.js',
      'https://develop.rohan-admin-panel.pages.dev/admin/assets/index.js',
    ],
  ])('routes %s to %s', (input, expected) => {
    expect(resolveUpstream(new URL(input))?.toString()).toBe(expected);
  });

  it.each([
    'https://rohangautam.dev/',
    'https://rohangautam.dev/administrator',
    'https://rohangautam.dev/blog/admin',
    'https://www.rohangautam.dev/admin',
    'https://api.rohangautam.dev/admin',
  ])('does not route %s', (input) => {
    expect(resolveUpstream(new URL(input))).toBeNull();
  });
});

describe('handle', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('falls through to the origin for unrouted paths', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('web'));
    vi.stubGlobal('fetch', fetchMock);
    const request = new Request('https://rohangautam.dev/administrator');

    await handle(request);

    expect(fetchMock).toHaveBeenCalledWith(request);
  });

  it('proxies method, body and headers to the upstream without following redirects', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);

    await handle(
      new Request('https://rohangautam.dev/admin/x?y=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"a":1}',
      })
    );

    const [proxied, init] = fetchMock.mock.calls[0] as [Request, RequestInit];
    expect(proxied.url).toBe('https://rohan-admin-panel.pages.dev/admin/x?y=1');
    expect(proxied.method).toBe('POST');
    expect(proxied.headers.get('Content-Type')).toBe('application/json');
    expect(proxied.headers.get('X-Forwarded-Host')).toBe('rohangautam.dev');
    expect(await proxied.text()).toBe('{"a":1}');
    expect(init.redirect).toBe('manual');
  });

  it.each([
    ['/admin/', 'https://rohangautam.dev/admin/'],
    ['https://rohan-admin-panel.pages.dev/admin/?a=1', 'https://rohangautam.dev/admin/?a=1'],
    ['https://accounts.google.com/o', 'https://accounts.google.com/o'],
  ])('maps upstream Location %s to %s', async (location, expected) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response(null, { status: 301, headers: { Location: location } }))
    );

    const response = await handle(new Request('https://rohangautam.dev/admin'));

    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(expected);
  });
});

describe('wrangler.toml', () => {
  it('declares a route pattern for every routed prefix, and nothing broader', () => {
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    const patterns = [...toml.matchAll(/pattern = "([^"]+)"/g)].map((m) => m[1]).sort();
    const expected = Object.entries(ROUTES)
      .flatMap(([host, routes]) => routes.map((r) => `${host}${r.prefix}*`))
      .sort();
    expect(patterns).toEqual(expected);
  });
});
