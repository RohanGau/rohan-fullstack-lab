---
status: proposed
---

# Move `apps/web` from `@cloudflare/next-on-pages` to `@opennextjs/cloudflare` on Workers

`@cloudflare/next-on-pages` was archived on 2026-10-01 and will receive no further fixes, including for Next.js security releases. `apps/web` is built with it (`pnpm web:build`, `web-cloudflare.yml`) and deployed to the `rohan-fullstack-lab` Pages project. We will move to the OpenNext Cloudflare adapter, which is the maintained path, and which deploys to **Cloudflare Workers** (with static assets) using the Next.js **Node.js** runtime.

Scope of the change, measured today:

- 13 files declare `export const runtime = 'edge'`; OpenNext requires the Node.js runtime, so these declarations are removed.
- No source file imports from `@cloudflare/next-on-pages` (`getRequestContext` is unused), so there is no runtime API to port.
- `wrangler.toml` moves from `pages_build_output_dir` to a Worker `main` plus `assets`; the existing `NEXT_INC_CACHE_R2_BUCKET` binding is already the name OpenNext expects for its R2 incremental cache.
- `public/_headers` stops being applied by Pages; headers are served by `next.config.ts` `headers()` (already the single source via `security-headers.mjs`), or by the Workers static-assets `_headers` support.
- `web-cloudflare.yml`, `web:build*`, `web:deploy*`, `web:local` and `cf:dev:3000` switch to `opennextjs-cloudflare build` / `deploy` / `preview`.

## Considered Options

- **Stay on next-on-pages**: rejected; archived tooling on the request path of the production site is an unpatchable security and compatibility risk, and it pins `apps/web` to the constrained Edge runtime.
- **Static export (`output: 'export'`) to Pages**: rejected; the site uses dynamic routes, route handlers (`rss.xml`, `llms.txt`) and server rendering that a static export cannot serve.
- **Move hosting to Vercel**: rejected; it splits the platform away from Cloudflare R2, Queues, Turnstile and the edge router in ADR-0002 for no functional gain.

## Consequences

- `apps/web` becomes a Worker on the `rohangautam.dev/*` and `stage.rohangautam.dev/*` routes. The `apps/edge-router` `/admin*` routes are more specific and keep winning, so ADR-0002's address table is unchanged.
- `apps/edge-router` currently falls through with `fetch(request)` for unrouted paths caught by its patterns (e.g. `/administrator`). Once `apps/web` is a Worker, that fall-through should use a **service binding** to the web Worker instead of a same-zone subrequest.
- Every page loses the Edge-runtime constraint; Node.js APIs that the Workers `nodejs_compat` flag provides become available, and bundle size against the Workers script limit must be checked in CI.
- Cutover follows the edge-router pattern: deploy to stage, verify CSP, ISR/R2 cache, Sentry and Lighthouse budgets (`lighthouserc.json`), then move the production route and retire the Pages project.
