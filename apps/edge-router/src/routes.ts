export interface Route {
  /** Path prefix owned by the upstream, matched on a segment boundary. */
  prefix: string;
  /** Upstream origin; the full request path and query are forwarded unchanged. */
  origin: string;
}

export type RouteTable = Readonly<Record<string, readonly Route[]>>;

export const ROUTES: RouteTable = {
  'rohangautam.dev': [{ prefix: '/admin', origin: 'https://rohan-admin-panel.pages.dev' }],
  'stage.rohangautam.dev': [
    { prefix: '/admin', origin: 'https://develop.rohan-admin-panel.pages.dev' },
  ],
};

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Returns the upstream URL for a public URL, or null when the request is not routed. */
export function resolveUpstream(url: URL, table: RouteTable = ROUTES): URL | null {
  const route = table[url.hostname]?.find((r) => matchesPrefix(url.pathname, r.prefix));
  if (!route) return null;
  return new URL(`${url.pathname}${url.search}`, route.origin);
}
