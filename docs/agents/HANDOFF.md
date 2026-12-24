# Handoff

_Last updated: 2026-12-25, web moves to a static export (ADR-0003)._

## Now

- Web is a static export on Pages (ADR-0003, #105). `stage.rohangautam.dev` served the **production** deployment until its DNS CNAME was pointed at `develop.rohan-fullstack-lab.pages.dev` (2026-12-25); a Pages custom domain serves production unless its CNAME targets a branch alias. CI smoke tests check the build ID (`SMOKE_EXPECT_BUILD_ID`) so a domain serving another deployment fails.
- Stage web builds set `NEXT_PUBLIC_DEPLOY_ENV=stage` (`apps/web/.env.stage`): an amber STAGE banner, `<meta robots noindex>` and `X-Robots-Tag: noindex` (added to `out/_headers` by `scripts/apply-deploy-env.mjs`). `verify-static-export.mjs` fails a stage build without noindex and any other build with it; the deploy smoke checks the same (`SMOKE_EXPECT_NOINDEX`). Pages Git-integration builds are disabled (2026-12-25); GitHub Actions is the only deployer.
- Released to production on 2026-12-22 (#73, #74, #76): Next.js 15.5.31 (critical RCE fix), mongoose 9 / `mongodb` 7.9, vitest 5, Node 24 everywhere (`.nvmrc`, `apps/api/Dockerfile`), static `ADMIN_TOKEN` path removed ([ADR-0001](../adr/0001-operators-google-only-no-static-admin-token.md)). Stage and production API report Node v24 with MongoDB and Redis up. The API deploys by hand (`pnpm api:deploy:stage|prod`); web and admin-panel deploy from CI.
- Security: `overrides` in `pnpm-workspace.yaml` force `proxy-addr` ≥ 2.0.8 and `cross-spawn` ≥ 7.1.2 (critical advisories reached the production API through Express, the MCP SDK and `glob`; the audit gate had waived them because it attributed them to `apps/admin` only). Drop the overrides once parents resolve fixed versions on their own.
- pnpm 12.30.1 (`packageManager` is the only version source; CI's `pnpm/action-setup` and the API image read it). Settings live in `pnpm-workspace.yaml`: `overrides`, `allowBuilds` (every dependency build script is denied; pnpm 10 skipped them silently) and `skills.dirs: []`. pnpm 11+ defaults apply: 1-day `minimumReleaseAge`, `strictDepBuilds`, `blockExoticSubdeps`.
- Deleted the retired react-admin app `apps/admin` and its manual `docker-build.yml`; `pnpm verify`, `lint`, `typecheck` and `test` no longer need `--filter=!admin`, and `pnpm build` builds `admin-panel`.
- CI: Turborepo cache, critical-only audit gate for live apps (`scripts/audit-gate.mjs`, fails closed), `api.yml` builds and smoke-tests the API Docker image, `ci-gate` is the only required check ([ADR-0004](../adr/0004-branch-protection-with-one-ci-gate-check.md)). API tests serve each file's app on 127.0.0.1 (`serveTestApp`); keep-alive is off in tests.
- Guardrails: `pnpm check` (pre-commit and `repo-checks.yml`) runs `check-env-secrets`, `check-agents` and `check-guardrails` (SHA pins, `permissions:`, every active app documented and covered by a PR workflow, no `ADMIN_TOKEN` reads, no git-ignored sources). API lint ratchet `--max-warnings 74`.
- API prod and stage share one Upstash Redis database. Every Redis key must be built with `redisKey()` (`apps/api/src/lib/redis-rest.ts`, prefix = `NODE_ENV`); `tests/redis.keys.test.ts` fails on any file that calls `redisRest` without it. Before 2026-12-25 the content cache, idempotency, agent-confirm, refresh-family and Google-nonce keys were unscoped, so stage and prod served each other's cached content.

## Next

1. Web static export ([ADR-0003](../adr/0003-move-web-off-next-on-pages.md); `feat/web-static`): then the API `repository_dispatch` rebuild trigger (`GITHUB_DISPATCH_TOKEN` Fly secret), release, Next 16.5.3, ESLint 10. OpenNext (#104) is superseded: server rendering exceeds the Free plan's 10 ms CPU.
2. Password login `POST /api/v1/auth/login` still exists, although ADR-0001 says Operators are Google-only. Decide: remove it or amend the ADR.
3. `apps/mcp-server` loads `apps/api/.env`, so it sees the API signing secrets. Give it its own env file.
4. Guardrails phases 2 to 4: scaffolds for new apps and packages, context hygiene, agent permissions and a doctor script.
5. Lower the API lint ratchet as `any` warnings are fixed (74 now).

## Waiting on the user

- `/api/v1/todos` POST, PUT and DELETE have no auth in production and no frontend uses them (listed in `KNOWN_UNGUARDED` in `routes.guards.test.ts`). Decide: guard with a permission or delete the routes.
- Delete `ADMIN_TOKEN` and `ENABLE_LEGACY_ADMIN_TOKEN` from Fly.io secrets, GitHub secrets and Bitwarden; `DOCKER_USERNAME` / `DOCKER_PASSWORD` were used only by the deleted `docker-build.yml`.
- `admin.rohangautam.dev` and `admin-stage.rohangautam.dev` have no DNS records but are still allowed origins in `apps/api/src/utils/constant.ts` ([ADR-0002](../adr/0002-multi-repo-verticals-composed-at-the-edge.md)).
- Fly config says `primary_region = 'bom'`, but the machines run in `sin`.

## Assumptions made

- Node 24 (`.nvmrc`) for CI and the API image; `engines` allows 22.19+.
- The panel at `/admin/` (`apps/admin-panel`) is the only operator UI.
