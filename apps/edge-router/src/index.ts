import { resolveUpstream, ROUTES, type RouteTable } from './routes';

/** Keeps upstream redirects on the public origin instead of leaking the *.pages.dev host. */
function rewriteLocation(response: Response, publicUrl: URL, upstream: URL): Response {
  const location = response.headers.get('Location');
  if (!location) return response;
  const target = new URL(location, upstream);
  if (target.origin !== upstream.origin) return response;
  const rewritten = new Response(response.body, response);
  rewritten.headers.set(
    'Location',
    `${publicUrl.origin}${target.pathname}${target.search}${target.hash}`
  );
  return rewritten;
}

export async function handle(request: Request, table: RouteTable = ROUTES): Promise<Response> {
  const publicUrl = new URL(request.url);
  const upstream = resolveUpstream(publicUrl, table);
  // Unrouted paths fall through to the zone's origin (the web Pages project).
  if (!upstream) return fetch(request);

  const proxied = new Request(upstream, request);
  proxied.headers.set('X-Forwarded-Host', publicUrl.host);
  const response = await fetch(proxied, { redirect: 'manual' });
  return rewriteLocation(response, publicUrl, upstream);
}

export default {
  fetch: (request: Request) => handle(request),
};
