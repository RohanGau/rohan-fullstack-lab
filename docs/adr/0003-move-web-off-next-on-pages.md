---
status: accepted
---

# Serve `apps/web` as a static export from Cloudflare Pages

`@cloudflare/next-on-pages` was archived on 2026-10-01 and gets no more fixes, including for Next.js security releases. We stop rendering `apps/web` on request: `next build` with `output: 'export'` writes a fully static site to `apps/web/out`, and CI uploads it to the existing `rohan-fullstack-lab` Pages project (`rohangautam.dev`; `develop` branch alias = `stage.rohangautam.dev`). Static asset requests use no Worker CPU, so the site fits the Workers Free plan (10 ms CPU per request) at any traffic.

Measured before deciding (Free plan, December 2026):

- next-on-pages server rendering: about 25 ms CPU per request; production returned error 1102 (CPU exceeded) from 2026-12-23 15:45 UTC until it recovered on 2026-12-24.
- OpenNext on Workers (stage): 12–655 ms CPU per request, 150–170 ms even for cached `/`, and still 12–420 ms with server Sentry removed. The cost is the Next.js server runtime itself.

How the site works as a static export:

- Every page is prerendered. Blog posts (by slug) and projects come from `generateStaticParams` with `dynamicParams = false`; OG images, `rss.xml`, `llms.txt` and `sitemap.xml` are generated files. Old `/blog/<id>` URLs 301 to the slug through a generated `_redirects`.
- `/blog` and `/project` prerender page 1 for crawlers; filters, search and pagination apply on the client from the URL after load.
- Security headers come from `public/_headers` (generated from `security-headers.mjs`); `/_next/static/*` is cached immutably.
- The build fails, and the live deployment stays, if the API is unreachable or returns no published content (`src/lib/server/staticContent.ts`, `scripts/verify-static-export.mjs`).
- Content changes need a rebuild: `web-cloudflare.yml` runs on a `repository_dispatch` (`content-updated`) sent by the API after content writes, daily on a schedule, and by hand. Each deploy smokes the build locally and the live site, and rolls production back to the previous deployment if the live smoke fails.
- Browser Sentry stays; server and edge Sentry are removed (there is no server).

## Considered Options

- **Stay on next-on-pages**: rejected; archived tooling on the request path, and server rendering exceeds the Free plan CPU limit.
- **OpenNext (`@opennextjs/cloudflare`) on Workers**: rejected; measured CPU (above) needs the Workers Paid plan. Revisit if the site needs per-request rendering.
- **Workers Paid plan with any server adapter**: rejected for now; a monthly cost for a site whose content changes a few times a week.
- **Move hosting to Vercel**: rejected; it splits the platform away from Cloudflare R2, Turnstile and the edge router in ADR-0002.

## Consequences

- Content is as fresh as the last build: normally about a minute after a write (API debounce plus build), at worst a day (schedule).
- Builds depend on the API: a build fails loudly rather than publishing an empty site.
- Filtered list URLs (`/blog?tags=...`) all serve the page-1 HTML with a canonical to `/blog`; they lose the per-URL `noindex`.
- Next.js upgrades no longer depend on a Cloudflare adapter; only build-time features matter.
- `apps/edge-router` `/admin*` routes are unchanged (ADR-0002).
