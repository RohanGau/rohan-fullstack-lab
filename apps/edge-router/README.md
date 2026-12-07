# edge-router

Cloudflare Worker that mounts separately deployed Pages projects under paths of `rohangautam.dev`. Decision and address table: [`docs/adr/0002`](../../docs/adr/0002-multi-repo-verticals-composed-at-the-edge.md).

| Public                         | Upstream                                   |
| ------------------------------ | ------------------------------------------ |
| `rohangautam.dev/admin*`       | `rohan-admin-panel.pages.dev` (`main`)     |
| `stage.rohangautam.dev/admin*` | `develop.rohan-admin-panel.pages.dev`      |
| everything else                | not routed — reaches the web Pages project |

- `src/routes.ts` is the route table; `wrangler.toml` route patterns must match it (a test enforces this).
- Prefixes match on a segment boundary, so `/administrator` is never routed.
- Upstream redirects that point at the `*.pages.dev` host are rewritten to the public origin.

## Commands

```bash
pnpm edge-router:test          # route table + proxy behaviour
pnpm edge-router:deploy:stage  # wrangler deploy --env stage
pnpm edge-router:deploy:prod   # wrangler deploy
```

## First deploy (cutover from the dashboard Worker)

The `/admin*` route is currently served by a Worker configured in the Cloudflare dashboard. Two Workers cannot own the same route.

1. In the dashboard, note the existing Worker's routes and confirm they match `wrangler.toml`.
2. Remove those routes from the dashboard Worker.
3. Run `pnpm edge-router:deploy:stage`, check `https://stage.rohangautam.dev/admin/` and a deep link such as `/admin/blogs`.
4. Repeat for production with `pnpm edge-router:deploy:prod`, then delete the dashboard Worker.

## Adding a path-mounted app

1. Add a `{ prefix, origin }` entry in `src/routes.ts` and the matching pattern in `wrangler.toml`.
2. Build the app with that base path (`base` in Vite/Astro, `basePath` in Next.js) and path-scoped `_headers` / `_redirects`.
3. Add the same rule to `Caddyfile.local`.
