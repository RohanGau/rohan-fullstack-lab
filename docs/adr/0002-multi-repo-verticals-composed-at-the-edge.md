---
status: accepted
---

# Separate repos per vertical, composed at the Cloudflare edge, each a modular monolith inside

The `rohangautam.dev` ecosystem is split into independently deployed repos rather than one monorepo or runtime micro-frontends: `rohan-fullstack-lab` (production web, admin panel, API, workers), `js-fundamentals` (zero-dependency language lab) and `frontend-architecture-lab` (curriculum experiments). Repos share **contracts and conventions**, never source: API types come from the API's OpenAPI spec, and the ADR format, C4 templates, CSP builder pattern and boundary lint rules are copied, not imported.

Each app gets exactly one address:

| App                         | Production                    | Stage                               | Mechanism                                                                                                                                                                    |
| --------------------------- | ----------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                  | `rohangautam.dev/*`           | `stage.rohangautam.dev/*`           | Pages custom domain                                                                                                                                                          |
| `apps/admin-panel`          | `rohangautam.dev/admin/*`     | `stage.rohangautam.dev/admin/*`     | `apps/edge-router` Worker route                                                                                                                                              |
| `apps/api`                  | `api.rohangautam.dev`         | `api-stage.rohangautam.dev`         | Proxied DNS → Fly.io                                                                                                                                                         |
| `js-fundamentals`           | `js.rohangautam.dev`          | —                                   | Pages custom domain                                                                                                                                                          |
| `frontend-architecture-lab` | `rohangautam.dev/lab/<app>/*` | `stage.rohangautam.dev/lab/<app>/*` | Per-app Worker route ([`frontend-architecture-lab` ADR-0004](https://github.com/RohanGau/frontend-architecture-lab/blob/develop/docs/adr/0004-labs-mount-under-lab-path.md)) |

Product surfaces and curriculum labs live on paths of the main origin (see `frontend-architecture-lab` ADR-0004 for the accepted same-origin trade-off); the API and `js-fundamentals` live on subdomains. The edge router is version-controlled in `apps/edge-router` and its Worker routes match **only** the prefixes it owns, so all other traffic reaches the web Pages project without a Worker hop.

## Considered Options

- **One monorepo for everything**: rejected; `js-fundamentals` (NodeNext ESM, no deps) and Docker/Astro/Python labs have toolchains and release cadences unrelated to production, and would slow and destabilise its CI.
- **Runtime micro-frontends (Module Federation / single-spa)**: rejected as the platform; it solves multiple teams composing one page and brings shared-singleton versioning, RSC/SSR boundary and CSP problems. It remains a contained lab experiment only.
- **Everything on paths behind a catch-all `/*` Worker**: rejected; it puts a Worker invocation and a single point of failure in front of every page view and forces `base`/`basePath` into every lab app.
- **Also proxy `rohangautam.dev/api/*` to the API**: rejected for now; web CSP `connect-src`, CORS and every client already target `api.rohangautam.dev`, and a second path would double the auth and caching surface for no measured gain. Revisit if CORS preflights show up as a measurable latency cost.
- **`admin.rohangautam.dev` as the admin address**: rejected; the panel is already built for `/admin/` (`vite.config.ts` `base`, `cloudflare-pages.ts` headers and redirects).

## Consequences

- The Worker currently configured in the Cloudflare dashboard for `/admin*` must be removed (or its routes released) in the same change that first deploys `apps/edge-router`, or the two will conflict.
- Lab apps under `/lab/<app>/*` share the `rohangautam.dev` origin with production and `/admin/`, meaning they share browser storage (including `admin-panel.refresh-token`); this risk is accepted in `frontend-architecture-lab` ADR-0004 while admin token storage is hardened separately. `js-fundamentals` remains same-site on its own subdomain, so production must still use **host-only** cookies (never `Domain=.rohangautam.dev`) and never trust a request just because it is same-site. The API sets no cookies today.
- `https://admin.rohangautam.dev` and `https://admin-stage.rohangautam.dev` in `apps/api/src/utils/constant.ts` no longer match a served address and should be removed once confirmed unused.
- `Caddyfile.local` mirrors this table locally (`/admin*` → panel, `/lab/react-app` + `/lab/react-app/*` → `react-app`, `/api/*` → API, everything else → web).
- Cross-repo API types are generated from the OpenAPI JSON spec at `GET /api-docs.json` on `apps/api`.
- Adding a new path-mounted app means: a route-table entry and route pattern in `apps/edge-router`, a matching `base`/`basePath` in the app, path-scoped `_headers`/`_redirects`, and a Caddy rule.
