# Handoff

_Last updated: 2026-12-23, web on Cloudflare Workers via OpenNext (Phase 1, ADR-0003)._

## Now

- Released to production on 2026-12-22 (#73, #74, #76): Next.js 15.5.31 (critical RCE fix), mongoose 9 / `mongodb` 7.9, vitest 5, Node 24 everywhere (`.nvmrc`, `apps/api/Dockerfile`), static `ADMIN_TOKEN` path removed ([ADR-0001](../adr/0001-operators-google-only-no-static-admin-token.md)). Stage and production API report Node v24 with MongoDB and Redis up. The API deploys by hand (`pnpm api:deploy:stage|prod`); web and admin-panel deploy from CI.
- Security: `overrides` in `pnpm-workspace.yaml` force `proxy-addr` ≥ 2.0.8 and `cross-spawn` ≥ 7.1.2 (critical advisories reached the production API through Express, the MCP SDK and `glob`; the audit gate had waived them because it attributed them to `apps/admin` only). Drop the overrides once parents resolve fixed versions on their own.
- pnpm 12.30.1 (`packageManager` is the only version source; CI's `pnpm/action-setup` and the API image read it). Settings live in `pnpm-workspace.yaml`: `overrides`, `allowBuilds` (every dependency build script is denied; pnpm 10 skipped them silently) and `skills.dirs: []`. pnpm 11+ defaults apply: 1-day `minimumReleaseAge`, `strictDepBuilds`, `blockExoticSubdeps`.
- Web: `apps/web` builds with `@opennextjs/cloudflare` 1.21 (Sentry v11 wrapped in `apps/web/worker.ts`) and deploys from CI to the Workers `rohan-web-stage` (`develop`) and `rohan-web` (`main`) on `*.workers.dev` only. CI checks the size (Workers Free 3 MiB gzip, 2,650 KiB now), smoke-tests the build on local workerd, deploys, smoke-tests again and rolls back on failure. The public domains still serve the last Pages deployment, which can no longer be rebuilt. Never add `runtime = 'edge'`.
- Deleted the retired react-admin app `apps/admin` and its manual `docker-build.yml`; `pnpm verify`, `lint`, `typecheck` and `test` no longer need `--filter=!admin`, and `pnpm build` builds `admin-panel`.
- CI: Turborepo cache, critical-only audit gate for live apps (`scripts/audit-gate.mjs`, fails closed), `api.yml` builds and smoke-tests the API Docker image, `ci-gate` is the only required check ([ADR-0004](../adr/0004-branch-protection-with-one-ci-gate-check.md)). API tests serve each file's app on 127.0.0.1 (`serveTestApp`); keep-alive is off in tests.
- Guardrails: `pnpm check` (pre-commit and `repo-checks.yml`) runs `check-env-secrets`, `check-agents` and `check-guardrails` (SHA pins, `permissions:`, every active app documented and covered by a PR workflow, no `ADMIN_TOKEN` reads, no git-ignored sources). API lint ratchet `--max-warnings 74`.

## Next

1. Web cutover (ADR-0003): route `stage.rohangautam.dev/*` to `rohan-web-stage` and verify; then production plus the `www` 301; then the edge-router service binding and Pages retirement. Then Next 16.5.3, then ESLint 10.
2. Password login `POST /api/v1/auth/login` still exists, although ADR-0001 says Operators are Google-only. Decide: remove it or amend the ADR.
3. `apps/mcp-server` loads `apps/api/.env`, so it sees the API signing secrets. Give it its own env file.
4. Guardrails phases 2 to 4: scaffolds for new apps and packages, context hygiene, agent permissions and a doctor script.
5. Lower the API lint ratchet as `any` warnings are fixed (74 now).

## Waiting on the user

- `CF_API_TOKEN` (GitHub secret) was created for Pages. Worker deploys need Account › Workers Scripts: Edit, Workers R2 Storage: Edit; the route cutover also needs Zone › Workers Routes: Edit.

- `/api/v1/todos` POST, PUT and DELETE have no auth in production and no frontend uses them (listed in `KNOWN_UNGUARDED` in `routes.guards.test.ts`). Decide: guard with a permission or delete the routes.
- Delete `ADMIN_TOKEN` and `ENABLE_LEGACY_ADMIN_TOKEN` from Fly.io secrets, GitHub secrets and Bitwarden; `DOCKER_USERNAME` / `DOCKER_PASSWORD` were used only by the deleted `docker-build.yml`.
- `admin.rohangautam.dev` and `admin-stage.rohangautam.dev` have no DNS records but are still allowed origins in `apps/api/src/utils/constant.ts` ([ADR-0002](../adr/0002-multi-repo-verticals-composed-at-the-edge.md)).
- Fly config says `primary_region = 'bom'`, but the machines run in `sin`.

## Assumptions made

- Node 24 (`.nvmrc`) for CI and the API image; `engines` allows 22.19+.
- The panel at `/admin/` (`apps/admin-panel`) is the only operator UI.
