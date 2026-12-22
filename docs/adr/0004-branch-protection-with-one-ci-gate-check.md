---
status: accepted
---

# Protect `main` with a pull request and one always-running `ci-gate` check

Until 2026-12-15 neither `main` nor `develop` was protected: any push could rewrite or delete them, and a push to `main` deploys production (web, admin panel, API image). We protect both. The difficulty is the required check: every quality workflow is path-filtered (`web-cloudflare.yml` on `apps/web/**`, `admin-panel.yml` on `apps/admin-panel/**`), and GitHub leaves a required check that never starts as "pending" forever.

Decision:

- `main`: pull request required (0 approvals, solo owner), required status check `ci-gate` (strict, branch must be up to date), admins included, no force-push or deletion.
- `develop`: no force-push or deletion, admins included; direct pushes allowed.
- `.github/workflows/ci-gate.yml` runs on every pull request to `main` or `develop`. It waits for all other check runs on the head commit and fails if any of them failed, was cancelled or timed out. Checks whose name ends in `(Advisory)` never block.

## Considered Options

- **PR only, no required check**: rejected; a red `quality` job would not stop a merge.
- **Require `quality` from web and admin directly**: rejected; PRs touching only `apps/api` or `apps/edge-router` would never be mergeable.
- **Drop path filters**: rejected; every PR would pay for full web and admin builds.

## Consequences

- A new workflow is covered automatically; it needs no change to branch protection. To make a job non-blocking, end its name with `(Advisory)`.
- The gate starts after a 30 s grace period; a workflow that registers later than that is not waited for. It costs one runner for the length of the slowest check.
- `docker-build.yml` (API) runs on push only and has no tests, so the gate does not cover the API yet. Adding a pull-request test job for `apps/api` is the next step.
- 2026-12-22: correction and follow-up. `docker-build.yml` builds the legacy `apps/admin` image, not the API; it is now manual-only. `api.yml` adds pull-request jobs for `apps/api` (lint, typecheck, tests), `apps/mcp-server`, `apps/worker-email` and `apps/edge-router`, so the gate covers them. All workflow actions are pinned to commit SHAs.
- Hotfixes go through a pull request too. Emergency bypass: an admin temporarily disables "include administrators".
