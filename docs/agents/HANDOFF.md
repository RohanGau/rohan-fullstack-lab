# Handoff

_Last updated: 2026-12-22, CI efficiency and security fixes (branch `chore/ci-efficiency`, PR into `develop`)._

## Now

- CI efficiency PR (`chore/ci-efficiency`): Next.js 15.4.4 → 15.5.31 (critical RCE advisories), mongoose 8 → 9 (`mongodb` 7.9 driver; pre hooks without `next()`, `returnDocument: 'after'`, `QueryFilter`), AWS SDK and vitest 5 everywhere. `security-audit.yml` now blocks only critical production advisories of live apps (`scripts/audit-gate.mjs`) and reports weekly; it was red on every run before. Deleted `flyio-keep-alive.yml` (never warmed anything: `min_machines_running=0`, never failed) and `secret-guard.yml` (duplicate of repo-checks). Web and admin-panel CI run on lockfile changes. Turborepo (`turbo.json`): `pnpm verify` is cached; CI caches `.turbo/cache`; web e2e reuses the quality job's Next build; Playwright browsers cached.
- Production still runs the vulnerable Next.js until this PR reaches `main`.
- Static `ADMIN_TOKEN` path removed from the API, MCP server and legacy admin ([ADR-0001](../adr/0001-operators-google-only-no-static-admin-token.md)). `POST /api/v1/auth/token` is gone (404); a static bearer gets 401 even with `ENABLE_LEGACY_ADMIN_TOKEN=true` (regression tests in `apps/api/tests/routes.permissions.test.ts`).
- New `.github/workflows/api.yml`: lint, typecheck and tests for `apps/api`; typecheck for `mcp-server`, `worker-email`, `edge-router`; edge-router tests. `ci-gate` picks it up automatically ([ADR-0004](../adr/0004-branch-protection-with-one-ci-gate-check.md)).
- `docker-build.yml` (legacy `apps/admin` image) is manual-only. Every workflow action is pinned to a commit SHA; `flyio-keep-alive.yml` has `permissions: {}`.
- API ESLint: `no-undef` is off for `.ts` (TypeScript checks it); lint has 0 errors, warnings remain (mostly `no-explicit-any`).
- Agent docs: `AGENTS.md` is canonical; `CLAUDE.md` imports it; `.github/copilot-instructions.md` points to it.
- Fixed on `develop`: `apps/api/.gitignore` had an unanchored `lib/` that hid `src/lib/circuitBreaker.ts`, so the API did not compile from a clean checkout (found by the new API CI). Rule is now `/lib/`; `check-guardrails` fails on any git-ignored source file.
- Phase 1: `pnpm check` (pre-commit and new `repo-checks.yml`) runs `check-env-secrets`, `check-agents` (shared with the siblings, plus `check-agents.local.mjs`) and `check-guardrails` (SHA pins, `permissions:`, every active app in [TRACKER](../TRACKER.md) and Layout and in a PR workflow `paths:`, no `ADMIN_TOKEN` reads). Skills moved to `.agents/skills/` (`.claude/skills` is a symlink). API: `tests/routes.guards.test.ts` fails on an unguarded mutation route; lint ratchet `--max-warnings 74`.

## Next

1. Delete `apps/admin` and `docker-build.yml` (cannot sign in any more).
2. Password login `POST /api/v1/auth/login` still exists, although ADR-0001 says Operators are Google-only. Decide: remove it or amend the ADR.
3. Root `Dockerfile` uses `node:18-alpine` (end of life); `apps/api/Dockerfile` uses node 20. Align on 20+ or 24 and add `.nvmrc`.
4. `apps/mcp-server` loads `apps/api/.env`, so it sees the API signing secrets. Give it its own env file.
5. Guardrails phases 2 to 4: scaffolds for new apps and packages, context hygiene, agent permissions and a doctor script.
6. Lower the API lint ratchet as `any` warnings are fixed (74 now).

## Waiting on the user

- Merge the CI efficiency PR into `develop`, check stage, then promote to `main` (production Next.js RCE fix).
- Web deploys with deprecated `@cloudflare/next-on-pages` (peer range ends at Next 15.5.2; 15.5.31 builds fine). Plan a move to `@opennextjs/cloudflare`.
- `/api/v1/todos` POST, PUT and DELETE have no auth in production and no frontend uses them (listed in `KNOWN_UNGUARDED` in `routes.guards.test.ts`). Decide: guard with a permission or delete the routes.
- Delete `ADMIN_TOKEN` and `ENABLE_LEGACY_ADMIN_TOKEN` from Fly.io secrets, GitHub secrets and Bitwarden.

## Assumptions made

- CI for the API uses Node 20 to match `apps/api/Dockerfile`; admin-panel CI stays on Node 24.
- `apps/admin` is retired rather than migrated; its login now shows "Legacy admin login is retired. Use the admin panel at /admin."
