# rohan-fullstack-lab

A living portfolio and engineering lab by **Rohan Kumar**: a `pnpm` monorepo that runs a real product end to end — public website, admin panel, REST API, async email worker, edge router and an MCP server — and documents the architecture decisions behind it.

- **Live site:** <https://rohangautam.dev> (stage: <https://stage.rohangautam.dev>)
- **API:** <https://api.rohangautam.dev> (Swagger UI at `/api-docs`, OpenAPI JSON at `/api-docs.json`)

---

## Table of contents

1. [Architecture at a glance](#architecture-at-a-glance)
2. [Repository layout](#repository-layout)
3. [Tech stack](#tech-stack)
4. [Local setup](#local-setup)
5. [Running the apps](#running-the-apps)
6. [Environment variables](#environment-variables)
7. [Common commands](#common-commands)
8. [Testing, linting and git hooks](#testing-linting-and-git-hooks)
9. [Deployment and CI/CD](#deployment-and-cicd)
10. [Key design decisions](#key-design-decisions)
11. [Further reading](#further-reading)
12. [Troubleshooting](#troubleshooting)

---

## Architecture at a glance

```
                    ┌────────────────────────── Cloudflare ───────────────────────────┐
 Browser ──────────▶│  edge-router (Worker)                                            │
                    │    /admin*  ─▶ admin-panel (Pages, Vite SPA)                     │
                    │    others   ─▶ web (Pages, Next.js 15)                           │
                    └───────────────┬──────────────────────────────────────────────────┘
                                    │  REST /api/v1 (JWT, X-Request-Id, X-Idempotency-Key)
                                    ▼
                    ┌─────────────── Fly.io ───────────────┐      ┌─ MongoDB (Mongoose)
                    │  api (Express 5, TypeScript)         │─────▶├─ Upstash Redis (rate limiting)
                    │                                      │      ├─ Cloudflare R2 (uploads/CDN)
                    └──────┬───────────────────────▲───────┘      └─ Sentry / Logtail
                           │ publish email events  │ bearer token
                           ▼                       │
              Cloudflare Queue ─▶ worker-email   mcp-server (stdio, agent tools)
                                  (Resend)
```

- **Frontends** (`web`, `admin-panel`) talk only to the API; they never touch the database.
- **Heavy side effects** (transactional email) are decoupled through a Cloudflare Queue consumed by `worker-email`. `EMAIL_DELIVERY_MODE=sync` sends inline for local development.
- **Shared contracts** live in `packages/types` and `packages/constants`; apps import them as `@fullstack-lab/types` and `@fullstack-lab/constants`.
- **Operators** (admin users) are separate from site users, sign in with Google only, and are authorized by roles and permissions ([ADR 0001](docs/adr/0001-operators-google-only-no-static-admin-token.md)).

## Repository layout

```
rohan-fullstack-lab/
├── apps/
│   ├── web/           Next.js 15 (App Router, RSC-first, Tailwind, Radix UI, Sentry) — port 3000
│   ├── api/           Express 5 + MongoDB/Mongoose + Redis + Swagger — port 5050
│   ├── admin-panel/   Vite + React 19 operator dashboard (current admin) — port 5174
│   ├── admin/         Legacy Create React App admin (still built by the Docker workflow)
│   ├── worker-email/  Cloudflare Worker queue consumer, sends mail via Resend
│   ├── edge-router/   Cloudflare Worker that mounts /admin* onto the admin-panel Pages project
│   └── mcp-server/    Model Context Protocol server exposing blog tools over stdio
├── packages/
│   ├── types/         Shared DTOs, entity interfaces, MCP schemas
│   └── constants/     Shared constants, headers, queue events, permission enums
├── docs/              ADRs, audits, implementation context, skills guide
├── .claude/           Agent skills and shared glossary
├── .github/workflows/ CI/CD pipelines
├── Caddyfile.local    Local mirror of the production address table
├── CLAUDE.md          Engineering guidelines for AI agents (and humans)
└── pnpm-workspace.yaml
```

## Tech stack

| Area          | Technology                                                          |
| ------------- | ------------------------------------------------------------------- |
| Language      | TypeScript everywhere                                               |
| Web           | Next.js 15, React 19, Tailwind CSS, Radix UI, Cloudflare Pages      |
| Admin         | React 19, Vite, Google Identity Services, Cloudflare Pages          |
| API           | Express 5, Mongoose, Zod/Joi validation, Swagger, Pino, Helmet      |
| Data          | MongoDB Atlas, Upstash Redis, Cloudflare R2                         |
| Edge          | Cloudflare Workers, Queues, Wrangler                                |
| Quality       | Vitest, ESLint, Prettier, Husky + lint-staged, Playwright (web e2e) |
| Platform      | Fly.io (API), Cloudflare (web, admin, workers), GitHub Actions      |
| Observability | Sentry, Logtail, Cloudflare Web Analytics, Web Vitals               |

## Local setup

### Prerequisites

- **Node.js ≥ 22.19** (enforced by the admin panel; use `nvm`/`fnm` to manage versions)
- **pnpm 10.14** — enable via Corepack: `corepack enable && corepack prepare pnpm@10.14.0 --activate`
- A **MongoDB** database (free Atlas cluster or a local `mongod`)
- Optional, depending on what you run:
  - Upstash Redis (required for rate limiting in `stage`/`production`; not needed in `development`)
  - Cloudflare account + R2 bucket (uploads), Resend key (email worker)
  - [Caddy](https://caddyserver.com) (local single-origin proxy), [Fly CLI](https://fly.io/docs/flyctl/) (API deploys)

### 1. Clone and install

```bash
git clone https://github.com/RohanGau/rohan-fullstack-lab.git
cd rohan-fullstack-lab
pnpm install        # also installs the Husky git hooks via the `prepare` script
```

### 2. Build the shared packages

The apps consume `packages/*` from their compiled output, so build them once (and again after changing them):

```bash
pnpm build:packages
```

The `api:dev`, `mcp:dev`, `test` and `worker:email:*` scripts run this step for you.

### 3. Configure environment files

```bash
cp apps/api/.env.example          apps/api/.env
cp apps/web/.env.example          apps/web/.env.local
cp apps/admin-panel/.env.example  apps/admin-panel/.env.local
cp apps/mcp-server/.env.example   apps/mcp-server/.env          # only if you run the MCP server
cp apps/worker-email/.dev.vars.example apps/worker-email/.dev.vars  # only if you run the email worker
```

Minimum to boot the API locally — edit `apps/api/.env`:

| Variable                                  | Notes                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| `MONGODB_URI`                             | Your MongoDB connection string                                         |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Required at startup, use ≥ 32 characters each (`openssl rand -hex 32`) |
| `GOOGLE_CLIENT_ID`, `SUPER_ADMIN_EMAIL`   | Needed to sign in to the admin panel as the first Super Admin          |
| `FRONTEND_ORIGIN`                         | `http://localhost:3000` (CORS)                                         |

Never commit real secrets. `.env*` files other than `*.example` are for your machine only.

## Running the apps

Start only what you need, each in its own terminal from the repo root:

| What         | Command                 | URL                               |
| ------------ | ----------------------- | --------------------------------- |
| API          | `pnpm api:dev`          | <http://localhost:5050>           |
| Web          | `pnpm web:dev`          | <http://localhost:3000>           |
| Admin panel  | `pnpm admin-panel:dev`  | <http://localhost:5174>           |
| Email worker | `pnpm worker:email:dev` | Wrangler dev server               |
| MCP server   | `pnpm mcp:dev`          | stdio (attach from an MCP client) |

Quick checks once the API is up:

```bash
curl http://localhost:5050/health         # health summary (also /health/live, /health/ready)
open http://localhost:5050/api-docs       # Swagger UI
curl http://localhost:5050/api-docs.json  # OpenAPI 3.0 JSON spec
```

Minimal full-stack loop: `pnpm api:dev` + `pnpm web:dev` (public site) and `pnpm admin-panel:dev` (operator UI).

### Optional: single-origin local proxy

To mirror production routing (`/api`, `/admin`, everything else) behind one HTTPS origin:

```bash
pnpm local:proxy     # Caddy → https://local.rohangautam.dev
```

Requires Caddy and a hosts entry for `local.rohangautam.dev` → `127.0.0.1`. Routes: `/api/*`, `/health*` → `:5050`, `/admin*` → `:5174`, everything else → `:3000`.

## Environment variables

Each app documents its own variables in its `.env.example`; the root `.env.example` is an index of the cross-cutting ones.

| File                                  | Covers                                                             |
| ------------------------------------- | ------------------------------------------------------------------ |
| `apps/api/.env.example`               | Mongo, CORS, Redis, R2, JWT, Google auth, Turnstile, email, Sentry |
| `apps/web/.env.example`               | API URL, site URL, CDN, Turnstile site key, analytics, Sentry      |
| `apps/admin-panel/.env.example`       | `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID` (build-time, not secret)   |
| `apps/mcp-server/.env.example`        | API base URL, bearer token, actor id, publish guard                |
| `apps/worker-email/.dev.vars.example` | Resend and email settings for Wrangler                             |
| `.env.example` (root)                 | Deployment tokens (Fly, Cloudflare) and cross-app overview         |

Stage/production values are injected via `apps/*/.env.stage` / `.env.production` (build time) or platform secrets (Fly secrets, Wrangler secrets, GitHub Actions secrets).

## Common commands

| Command                        | Purpose                                          |
| ------------------------------ | ------------------------------------------------ |
| `pnpm install`                 | Install all workspace dependencies               |
| `pnpm build:packages`          | Build `packages/*` (types, constants)            |
| `pnpm build`                   | Build packages, API, web and legacy admin        |
| `pnpm build:api`               | Compile the API to `apps/api/dist`               |
| `pnpm web:build`               | Build the web app for Cloudflare Pages           |
| `pnpm web:local`               | Build web and serve it with `wrangler pages dev` |
| `pnpm admin-panel:build:stage` | Build the admin panel with stage env             |
| `pnpm mcp:build`               | Build the MCP server                             |
| `pnpm lint` / `pnpm format`    | Lint / Prettier across all workspaces            |
| `pnpm test`                    | Build packages, then run every workspace's tests |
| `pnpm test:api`                | API Vitest suite                                 |
| `pnpm admin-panel:test`        | Admin panel Vitest suite                         |
| `pnpm edge-router:test`        | Route-table and proxy tests                      |

Per-app extras: `pnpm --filter web typecheck`, `pnpm --filter web test:e2e` (Playwright), `pnpm --filter admin-panel typecheck`.

## Testing, linting and git hooks

- **Vitest** is the test runner in the API, web, admin panel, constants and edge-router. API tests use `mongodb-memory-server`, so they run without an external database.
- Tests must assert deterministic behaviour (no `expect([200, 500]).toContain(status)`), and bug fixes ship with a regression test.
- **Husky pre-commit** runs `lint-staged` (Prettier on staged files) and lints `apps/admin-panel` when its TypeScript is staged.
- Before opening a PR: `pnpm lint && pnpm test`.

## Deployment and CI/CD

| Target       | How                                                                                      | Trigger / workflow                       |
| ------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------- |
| API (Fly.io) | `pnpm api:deploy:stage` / `pnpm api:deploy:prod` (Docker, remote build)                  | Docker build & deploy workflow           |
| Web          | `pnpm web:stage` / `pnpm web:prod` → Cloudflare Pages (`develop` = stage, `main` = prod) | `web-cloudflare.yml`                     |
| Admin panel  | `pnpm admin-panel:stage` / `pnpm admin-panel:prod` → Cloudflare Pages                    | `admin-panel.yml`                        |
| Email worker | `pnpm worker:email:deploy` (set `RESEND_API_KEY`, `ADMIN_EMAIL`, `EMAIL_FROM` secrets)   | manual                                   |
| Edge router  | `pnpm edge-router:deploy:stage` / `:prod`                                                | manual; see `apps/edge-router/README.md` |

Branch model: `develop` → stage, `main` → production. Other workflows: `security-audit.yml` (dependency audit) and `flyio-keep-alive.yml` (periodic health ping).

## Key design decisions

- **Idempotent mutations.** `X-Request-Id` and `X-Idempotency-Key` are propagated end to end.
- **Security by default.** `sanitizeMongoFilter` with an explicit allowlist on query endpoints; Redis-backed rate limiting enforced in stage/production; short-lived JWT access tokens with refresh rotation; no static admin token; graceful shutdown flushes Sentry and closes DB connections.
- **RSC-first web.** Server Components by default, `'use client'` only when state/events/browser APIs are required; standards in [`.claude/skills/web-portal-standards/SKILL.md`](.claude/skills/web-portal-standards/SKILL.md).
- **Shared types, one source of truth.** Never duplicate interfaces across apps; add them to `packages/types`.
- **Composed at the edge.** Independent verticals are mounted under one domain by `edge-router` ([ADR 0002](docs/adr/0002-multi-repo-verticals-composed-at-the-edge.md)).

Architecture decision records live in [`docs/adr/`](docs/adr). ADR 0003 (moving the web app off `@cloudflare/next-on-pages`) is currently _proposed_.

> **Known gap:** `apps/mcp-server` authenticates with a bearer token, but the API no longer accepts the static admin token (ADR 0001), so MCP write calls return 401 until a service-credential type exists. See [`MCP_ROADMAP.md`](MCP_ROADMAP.md).

## Further reading

- [`CLAUDE.md`](CLAUDE.md) — engineering guidelines and agent workflows
- [`docs/CLAUDE_SKILLS_GUIDE.md`](docs/CLAUDE_SKILLS_GUIDE.md) — agent skills playbook
- [`docs/IMPLEMENTATION_CONTEXT.md`](docs/IMPLEMENTATION_CONTEXT.md) — system state and past implementation notes
- [`docs/WEB_PORTAL_AUDIT_2026.md`](docs/WEB_PORTAL_AUDIT_2026.md) — web portal audit
- [`STAFF_ENGINEER_REVIEW.md`](STAFF_ENGINEER_REVIEW.md) — staff-level review checklist
- [`GLOSSARY-MAP.md`](GLOSSARY-MAP.md) — domain vocabulary (skills, admin access)
- Per-app READMEs: [`apps/edge-router`](apps/edge-router/README.md), [`apps/mcp-server`](apps/mcp-server/README.md), [`apps/worker-email`](apps/worker-email/README.md)

## Troubleshooting

| Symptom                                     | Fix                                                                              |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| `Cannot find module '@fullstack-lab/types'` | Run `pnpm build:packages`                                                        |
| API exits at startup about JWT secrets      | Set `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` in `apps/api/.env`              |
| API cannot connect to the database          | Check `MONGODB_URI` and your Atlas IP allow-list                                 |
| CORS errors in the browser                  | Align `FRONTEND_ORIGIN` in the API env with the origin you're using              |
| Admin panel refuses to start                | Ensure `VITE_API_URL` and `VITE_GOOGLE_CLIENT_ID` are set and Node is ≥ 22.19    |
| Admin sign-in rejected                      | Operators must be pre-registered; set `SUPER_ADMIN_EMAIL` to your Google account |
| Port already in use                         | API 5050, web 3000, admin panel 5174 — stop the other process or change the port |

---

© Rohan Kumar
