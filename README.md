# rohan-fullstack-lab

A living portfolio and production platform: the public site **[rohangautam.dev](https://rohangautam.dev)**, its admin panel, API and background workers, built as a pnpm monorepo to practise high-scale Node/Express backend and full-stack engineering.

| Environment | Site                                                   | Admin panel                    | API                                                         |
| ----------- | ------------------------------------------------------ | ------------------------------ | ----------------------------------------------------------- |
| Production  | [rohangautam.dev](https://rohangautam.dev)             | `rohangautam.dev/admin/`       | [api.rohangautam.dev](https://api.rohangautam.dev/api-docs) |
| Stage       | [stage.rohangautam.dev](https://stage.rohangautam.dev) | `stage.rohangautam.dev/admin/` | `api-stage.rohangautam.dev`                                 |
| Local       | `localhost:3000` or `https://local.rohangautam.dev`    | `localhost:5174/admin/`        | `localhost:5050`                                            |

---

## What's in the repo

| Path                 | What it is                                                                          | Stack                                                    | Runs on                     |
| -------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------------------- |
| `apps/web`           | Public site: portfolio, about, blog, projects, contact                              | Next.js 15 App Router, Tailwind, Radix, Sentry           | Cloudflare Pages (static)   |
| `apps/admin-panel`   | Operator UI for content, roles, assets, inbox (Google sign-in only)                 | Vite, React 19, MUI, TanStack Query + Router             | Cloudflare Pages, `/admin/` |
| `apps/api`           | REST API (`/api/*`), Swagger at `/api-docs` (`/api-docs.json`), health at `/health` | Express, TypeScript, MongoDB/Mongoose, Upstash Redis, R2 | Fly.io (`bom`)              |
| `apps/worker-email`  | Queue consumer that sends transactional email                                       | Cloudflare Worker + Queues, Resend                       | Cloudflare Workers          |
| `apps/edge-router`   | Mounts `/admin*` of the site on the admin Pages project                             | Cloudflare Worker                                        | Cloudflare Workers          |
| `apps/mcp-server`    | MCP tools for agents to draft and manage blogs through the API                      | Model Context Protocol over stdio                        | Local                       |
| `apps/admin`         | **Legacy** React Admin panel, being replaced by `apps/admin-panel`                  | Create React App                                         | Docker                      |
| `packages/types`     | Shared DTOs and entity interfaces (`@fullstack-lab/types`)                          | TypeScript                                               | —                           |
| `packages/constants` | Shared constants, permission catalogue, queue events (`@fullstack-lab/constants`)   | TypeScript                                               | —                           |

## How it fits together

```mermaid
flowchart LR
  visitor([Visitor]) --> web[apps/web<br/>static Next.js export on Pages]
  operator([Operator]) --> router[apps/edge-router<br/>/admin*] --> admin[apps/admin-panel<br/>Vite SPA on Pages]
  admin -- Google ID token --> google[(Google Identity)]
  web -- JSON / CORS --> api[apps/api<br/>Express on Fly.io]
  admin -- JSON + JWT --> api
  api --> mongo[(MongoDB)]
  api --> redis[(Upstash Redis)]
  api --> r2[(Cloudflare R2)]
  api -- email jobs --> queue[[Cloudflare Queue]] --> worker[apps/worker-email] --> resend[(Resend)]
```

- **One address per app.** Product apps live on paths of `rohangautam.dev`; the API and experiments live on subdomains. See [ADR-0002](docs/adr/0002-multi-repo-verticals-composed-at-the-edge.md).
- **Operators, not users, run the admin panel.** They sign in with Google only; the API issues short-lived JWTs and checks one permission per route. See [ADR-0001](docs/adr/0001-operators-google-only-no-static-admin-token.md).
- **Shared shapes come from `packages/*`.** Apps never redefine DTOs or permissions.

### A request, end to end

1. A visitor opens `rohangautam.dev/blog/<id>`. Cloudflare Pages serves the prebuilt HTML of `apps/web`; it was rendered at build time from `GET https://api.rohangautam.dev/api/...` and is rebuilt when content changes (ADR-0003).
2. The API checks CORS and rate limits (Redis), reads MongoDB, and returns JSON; images come from R2 via `assets.rohangautam.dev`.
3. An Operator opens `rohangautam.dev/admin/`. `apps/edge-router` proxies the request to the admin Pages project, the SPA signs in with Google, and the API exchanges the Google ID token for its own JWTs.
4. When a slot is booked (`POST /api/v1/slots`), the API sends the notification email directly (`EMAIL_DELIVERY_MODE=sync`) or publishes it to the Cloudflare Queue (`queue`, or `dual` for both), where `apps/worker-email` delivers it through Resend.

---

## Local setup

### Prerequisites

- **Node.js 24** (`.nvmrc`; 22.19+ works) and **pnpm 12** — `corepack enable` picks the version from `package.json`.
- **MongoDB** — a local instance or a free Atlas cluster.
- Optional: **Caddy** (`brew install caddy`) for the same-origin proxy, **Upstash Redis** for rate limiting, a **Cloudflare** account for R2, Queues and deploys.

### 1. Install

```bash
git clone git@github.com:RohanGau/rohan-fullstack-lab.git
cd rohan-fullstack-lab
corepack enable
pnpm install
```

### 2. Configure environment

```bash
cp apps/api/.env.example         apps/api/.env
cp apps/web/.env.example         apps/web/.env.local
cp apps/admin-panel/.env.example apps/admin-panel/.env.local
```

The API refuses to start without these in `apps/api/.env` (it loads `.env` in development and `.env.<NODE_ENV>` otherwise):

| Variable                                                                                    | Why                                                                     |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `MONGODB_URI`                                                                               | Database connection                                                     |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`                                                   | Operator session tokens; use two different long random strings          |
| `GOOGLE_CLIENT_ID`                                                                          | Verifies Operator Google sign-in; same value as `VITE_GOOGLE_CLIENT_ID` |
| `SUPER_ADMIN_EMAIL`                                                                         | Bootstraps the first Super Admin Operator on startup                    |
| `CLOUDFLARE_R2_ACCOUNT_ID`, `..._ACCESS_KEY_ID`, `..._SECRET_ACCESS_KEY`, `..._BUCKET_NAME` | Asset uploads (any value boots the API; uploads need real keys)         |

Everything else in `.env.example` is optional locally. For the web app, `NEXT_PUBLIC_API_URL=http://localhost:5050` points it at your local API, and the Turnstile test key in `.env.example` always passes.

### 3. Run

Each app in its own terminal:

```bash
pnpm api:dev           # builds packages/*, then API on http://localhost:5050
pnpm web:dev           # site on http://localhost:3000
pnpm admin-panel:dev   # admin panel on http://localhost:5174/admin/
```

Check it works:

- `http://localhost:5050/health` — API health (also `/health/live`, `/health/ready`)
- `http://localhost:5050/api-docs` — Swagger UI for every endpoint (OpenAPI JSON at `/api-docs.json`)
- `http://localhost:3000` — site rendering data from your local API
- `http://localhost:5174/admin/` — sign in with the Google account in `SUPER_ADMIN_EMAIL`

### 4. Optional: production-like single origin

`Caddyfile.local` mirrors production routing on one HTTPS origin: `/api/*` and `/health*` → API, `/admin*` → admin panel, everything else → web.

```bash
pnpm local:proxy   # https://local.rohangautam.dev
```

`local.rohangautam.dev` must resolve to `127.0.0.1` (add it to `/etc/hosts` if it doesn't), and Caddy's local CA must be trusted (`caddy trust`). In this mode set `VITE_API_URL=https://local.rohangautam.dev` in `apps/admin-panel/.env.local`.

### Other apps

- **Email worker:** `cp apps/worker-email/.dev.vars.example apps/worker-email/.dev.vars`, then `pnpm worker:email:dev`. See [its README](apps/worker-email/README.md).
- **MCP server:** `cp apps/mcp-server/.env.example apps/mcp-server/.env`, then `pnpm mcp:dev`. See [its README](apps/mcp-server/README.md).
- **Edge router:** `pnpm edge-router:test`. See [its README](apps/edge-router/README.md) before the first deploy.

---

## Testing and quality

```bash
pnpm test                         # build packages, then every workspace's tests
pnpm test:api                     # API only (Vitest)
pnpm admin-panel:test             # admin panel only
pnpm --filter web test            # web unit tests; `test:e2e` for Playwright
pnpm edge-router:test             # route table and proxy behaviour
pnpm lint                         # ESLint in every workspace
pnpm format                       # Prettier in every workspace
pnpm web:analyze                  # web bundle analyzer
```

A Husky pre-commit hook runs Prettier on staged files (`lint-staged`) and lints the admin panel when its TypeScript changes.

## Security and observability

- **API hardening:** Helmet, CORS allow-list, 1 MB body limit, request timeouts, Redis-backed rate limiting (required in stage/production), brute-force protection, `sanitizeMongoFilter` with explicit field allow-lists, Joi/Zod validation, idempotency keys, and an audit-log middleware.
- **Reliability:** circuit breaker around email delivery, graceful shutdown that closes DB connections and flushes Sentry, readiness probes (`/health/ready` checks MongoDB and Redis).
- **Tracing:** `X-Request-Id` flows from browser to API logs (Pino, shipped to Logtail); Sentry covers errors and traces in web and API.
- **Web:** CSP and security headers are generated from one source (`pnpm --filter web sync:headers`, verified by `check:headers`); analytics are Cloudflare Web Analytics, GA4 and Web Vitals.

## AI agents and MCP

The repo is set up to be worked on with coding agents. Skills live in [`.claude/skills/`](.claude/skills/) (37 of them) and are described in the [Skills guide](docs/CLAUDE_SKILLS_GUIDE.md); start with `/ask-rohan` if unsure which to use.

| Stage         | Skills                                                            |
| ------------- | ----------------------------------------------------------------- |
| Clarify       | `/grill-with-docs`, `/grill-me`, `/wait-what`                     |
| Design        | `/domain-modeling`, `/codebase-design`, `/prototype`, `/research` |
| Plan          | `/to-spec`, `/to-tickets`, `/wayfinder`                           |
| Build         | `/tdd`, `/implement`, `/implement-spec`                           |
| Verify & ship | `/diagnosing-bugs`, `/code-review`, `/pr`, `/retro`               |

- **`apps/web` rules:** every change there must follow [`web-portal-standards`](.claude/skills/web-portal-standards/SKILL.md) (RSC-first, Core Web Vitals, SEO/GEO, CSP, accessibility, verification gates). [`.agent/rules/`](.agent/rules/web-portal-standards.md) enforces this for other agent tools.
- **Vocabulary:** [`GLOSSARY-MAP.md`](GLOSSARY-MAP.md) links the glossaries ([skills](.claude/GLOSSARY.md), [admin access](apps/api/GLOSSARY.md)). Use those terms (for example **Operator**, not "admin user").
- **Guardrails:** `git-guardrails-claude-code` blocks destructive git commands in Claude Code.
- **MCP server and agent gateway:** `apps/mcp-server` exposes six blog tools (`blogs_list_recent`, `blogs_get_by_id_or_slug`, `blogs_create_draft`, `blogs_update_draft`, `blogs_delete_draft`, `blogs_publish_blog`). `apps/api` serves `POST /api/v1/agent/chat` and `/agent/confirm` behind `AGENT_GATEWAY_ENABLED`, with a read / write / confirm-required policy and single-use, expiring confirmation tokens. Publishing stays off unless `MCP_ALLOW_BLOG_PUBLISH=true`. The phased plan is in [`MCP_ROADMAP.md`](MCP_ROADMAP.md).

## Branches, CI and deploys

`develop` deploys to **stage**, `main` deploys to **production**. Open pull requests into `develop`.

| App                 | How it ships                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`          | `.github/workflows/web-cloudflare.yml`: checks on PRs; static build + Pages deploy on push to `develop` / `main`, on API content changes and daily. Local: `pnpm web:local`                                                                                        |
| `apps/admin-panel`  | `.github/workflows/admin-panel.yml`: format, lint, typecheck, tests, build, bundle-size budget, Pages preview on PRs; deploy on push. Manual: `pnpm admin-panel:stage`, `pnpm admin-panel:prod`                                                                    |
| `apps/api`          | `.github/workflows/api.yml`: lint, typecheck, tests and Docker build on PRs; on push to `develop` / `main` deploys to Fly.io (`rohan-backend-api-stage` / `rohan-backend-api`) and checks `/health/ready`. Manual: `pnpm api:deploy:stage`, `pnpm api:deploy:prod` |
| `apps/worker-email` | `pnpm worker:email:deploy` (secrets via `wrangler secret put`)                                                                                                                                                                                                     |
| `apps/edge-router`  | `pnpm edge-router:deploy:stage`, `pnpm edge-router:deploy:prod`                                                                                                                                                                                                    |

Also: `security-audit.yml` blocks PRs that add a critical advisory to a production dependency (`node scripts/audit-gate.mjs`) and posts a full weekly report. `repo-checks.yml` runs `pnpm check` on every PR.

---

## Docs and decisions

- [`docs/adr/`](docs/adr/) — Architecture Decision Records. Write one for any decision that is costly to reverse.
  - [0001](docs/adr/0001-operators-google-only-no-static-admin-token.md) Operators sign in with Google only
  - [0002](docs/adr/0002-multi-repo-verticals-composed-at-the-edge.md) Multi-repo verticals composed at the Cloudflare edge
  - [0003](docs/adr/0003-move-web-off-next-on-pages.md) Serve `apps/web` as a static export from Cloudflare Pages
  - [0004](docs/adr/0004-branch-protection-with-one-ci-gate-check.md) Protect `main` with a PR and one `ci-gate` check
- [`AGENTS.md`](AGENTS.md) — engineering conventions and guardrails for coding agents (`CLAUDE.md` imports it); session memory in [`docs/agents/`](docs/agents/).
- [`docs/CLAUDE_SKILLS_GUIDE.md`](docs/CLAUDE_SKILLS_GUIDE.md) — agent skills playbook and lifecycle.
- [`docs/IMPLEMENTATION_CONTEXT.md`](docs/IMPLEMENTATION_CONTEXT.md) — Feb 2026 snapshot: security, observability, SEO, analytics and MCP work done, plus known issues.
- [`docs/WEB_PORTAL_AUDIT_2026.md`](docs/WEB_PORTAL_AUDIT_2026.md) — `apps/web` audit and remediation backlog.
- [`STAFF_ENGINEER_REVIEW.md`](STAFF_ENGINEER_REVIEW.md) — staff-level gap analysis and priority matrix.
- [`MCP_ROADMAP.md`](MCP_ROADMAP.md) — phased MCP and agent-gateway plan.
- Related repos: [`js-fundamentals`](https://github.com/RohanGau/js-fundamentals) (language lab), [`frontend-architecture-lab`](https://github.com/RohanGau/frontend-architecture-lab) (architecture curriculum experiments).

## Known in-flight work

- **Admin panel migration:** the static `ADMIN_TOKEN` path and its `/api/v1/auth/token` exchange are removed (ADR-0001), so the legacy `apps/admin` can no longer sign in. It stays in the tree, and its Docker workflow is manual-only, until the app is deleted.
- **Edge router cutover:** `/admin*` is still served by a Worker configured in the Cloudflare dashboard until `apps/edge-router` is deployed.
- **MCP and agents:** `apps/mcp-server` authenticates only with `MCP_API_BEARER_TOKEN` (an Operator access token); there is no static-token fallback. A long-lived service credential is not designed yet. The `/assistant` web UI, remote MCP transport and a dedicated MCP audit model are not built yet (see [`MCP_ROADMAP.md`](MCP_ROADMAP.md)).
