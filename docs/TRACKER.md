# Tracker

What exists, its status and how it ships. `scripts/check-agents.local.mjs` checks that every folder in `apps/` has a row here and in the AGENTS.md layout; `scripts/check-guardrails.mjs` checks that every `active` app is covered by a CI workflow. Work in flight lives in [agents/HANDOFF.md](agents/HANDOFF.md).

## Apps

| App                 | Package        | Status | CI (blocking through `ci-gate`) | Deploy                                                     |
| ------------------- | -------------- | ------ | ------------------------------- | ---------------------------------------------------------- |
| `apps/web`          | `web`          | active | `web-cloudflare.yml`            | CI: `develop` → stage, `main` → production (Pages)         |
| `apps/api`          | `node-backend` | active | `api.yml`                       | Manual: `pnpm api:deploy:stage` / `api:deploy:prod` (Fly)  |
| `apps/admin-panel`  | `admin-panel`  | active | `admin-panel.yml`               | CI: `develop` → stage, `main` → production (Pages)         |
| `apps/edge-router`  | `edge-router`  | active | `api.yml`                       | Manual: `pnpm --filter edge-router deploy:stage` / `:prod` |
| `apps/worker-email` | `worker-email` | active | `api.yml`                       | Manual: `pnpm worker:email:deploy`                         |
| `apps/mcp-server`   | `mcp-server`   | active | `api.yml`                       | None (local stdio)                                         |

Status: `active` (CI required) or `retired` (no new work; scheduled for deletion).

## Decisions

This repo's ADRs:

- [ADR-0001](adr/0001-operators-google-only-no-static-admin-token.md) Operators sign in with Google; no static admin token.
- [ADR-0002](adr/0002-multi-repo-verticals-composed-at-the-edge.md) Multi-repo verticals composed at the Cloudflare edge.
- [ADR-0003](adr/0003-move-web-off-next-on-pages.md) Serve `apps/web` as a static export from Cloudflare Pages.
- [ADR-0004](adr/0004-branch-protection-with-one-ci-gate-check.md) Protect `main` with a PR and one `ci-gate` check.
- [ADR-0005](adr/0005-learning-content-lives-in-the-api-code-stays-in-git.md) Learning content lives in the API and ships as versioned releases; code, tests and visualizers stay in git.

Sibling repos mounted by the edge router (ADR-0002) keep their own indexes: [js-fundamentals](https://github.com/RohanGau/js-fundamentals/blob/main/docs/TRACKER.md), [data-structure-and-algorithm](https://github.com/RohanGau/data-structure-and-algorithm/blob/main/docs/TRACKER.md), [frontend-architecture-lab](https://github.com/RohanGau/frontend-architecture-lab/blob/main/docs/TRACKER.md).
