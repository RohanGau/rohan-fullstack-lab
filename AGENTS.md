# AGENTS.md

Instructions for any coding agent (Copilot, Claude Code, Codex, Cursor, Gemini) working in this repo. This file is the single source of truth: `CLAUDE.md` imports it and `.github/copilot-instructions.md` points to it. Humans start at [README.md](README.md).

## What this repo is

The production platform behind [rohangautam.dev](https://rohangautam.dev): public site, admin panel, API, workers and an MCP server, in one pnpm monorepo.

- Ecosystem: one of four repos in `~/work`: rohan-fullstack-lab (production, this repo), [js-fundamentals](https://github.com/RohanGau/js-fundamentals) (`/js/`), [data-structure-and-algorithm](https://github.com/RohanGau/data-structure-and-algorithm) (`/dsa/`), [frontend-architecture-lab](https://github.com/RohanGau/frontend-architecture-lab) (`/lab/`). The edge router here mounts them ([ADR-0002](docs/adr/0002-multi-repo-verticals-composed-at-the-edge.md)).
- Vocabulary: [GLOSSARY-MAP.md](GLOSSARY-MAP.md), [apps/api/GLOSSARY.md](apps/api/GLOSSARY.md), [.claude/GLOSSARY.md](.claude/GLOSSARY.md).
- Decisions: [docs/adr/](docs/adr/). Secrets: [docs/SECRETS.md](docs/SECRETS.md).

## Session protocol (do this every time)

**Start:** read [docs/agents/HANDOFF.md](docs/agents/HANDOFF.md), then [docs/agents/PREFERENCES.md](docs/agents/PREFERENCES.md), then [docs/TRACKER.md](docs/TRACKER.md) (apps, status, CI, deploy) and the ADRs that touch the area you will change.

**End:** run `pnpm check`, then update HANDOFF (Now, Next, Waiting on the user, Assumptions; under 60 lines). Add every new user answer to PREFERENCES.

## Decide, don't ask

Default to acting. If something is ambiguous, check PREFERENCES and the ADRs; if still open, pick the smallest reversible option, note it under **Assumptions** in HANDOFF, and continue. Ask only for destructive actions, secrets, money, or production deploys.

## Layout

```
apps/
  web/            # Next.js 15 (App Router, RSC-first) on Cloudflare Pages; standards: .agents/skills/web-portal-standards/SKILL.md
  api/            # package `node-backend`: Express + TypeScript + MongoDB/Mongoose + Redis on Fly.io
                  #   routes/ -> controllers/ -> services/ -> models/, plus middleware/, validation/
  admin-panel/    # current admin UI (Vite), own Pages project, mounted at /admin by the edge router
  admin/          # RETIRED react-admin app; cannot sign in since ADMIN_TOKEN was removed. Do not extend.
  edge-router/    # Cloudflare Worker mounting Pages projects under paths; src/routes.ts must match wrangler.toml (test enforces) and Caddyfile.local
  worker-email/   # Cloudflare Worker queue consumer sending email via Resend
  mcp-server/     # MCP server (stdio) exposing agent tools over the API
packages/
  types/          # shared DTOs, entity interfaces, MCP schemas (apps consume the BUILT output)
  constants/      # shared constants; one folder per feature with a single index.ts, helpers in utils/
docs/TRACKER.md   # one row per app: status active | retired, CI workflow, deploy path
docs/adr/         # decisions; docs/agents/ = agent memory (HANDOFF, PREFERENCES, GLOSSARY)
scripts/          # check-env-secrets, check-agents (+ .local), check-guardrails: `pnpm check`; audit-gate: `pnpm check:audit`
turbo.json        # Turborepo task graph (build before lint/typecheck/test) and cache; `pnpm verify` runs it
.agents/skills/   # agent skills (.claude/skills symlinks here); guide: docs/CLAUDE_SKILLS_GUIDE.md
.github/workflows # ci-gate (required), repo-checks, api, admin-panel, web-cloudflare, security-audit, docker-build (manual)
```

## Commands

```bash
pnpm install --frozen-lockfile
pnpm check                                # guardrails, no install needed, <1 s: env secrets, agent docs, workflows, app coverage
pnpm verify                               # every app (not retired admin): format, headers, lint, typecheck, test; cached by Turborepo
pnpm verify:changed                       # same, only packages changed since origin/develop and their dependents
pnpm check:audit                          # fails on a critical advisory in a production dependency (what security-audit.yml runs)
pnpm build:packages                       # turbo builds packages/*; lint/typecheck/test via turbo build them for you
pnpm api:dev | pnpm web:dev | pnpm admin-panel:dev | pnpm mcp:dev
```

Checks per area (run the ones for what you touched before you say "done"; CI runs the same through `pnpm turbo run <tasks> --filter=<app>`). Every app uses the same task names: `lint`, `typecheck`, `test`, `build`.

| Area                                   | Commands                                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `apps/api`                             | `pnpm turbo run lint typecheck test --filter=node-backend`                                                 |
| `apps/admin-panel`                     | `pnpm turbo run format:check lint typecheck test build size --filter=admin-panel`                          |
| `apps/web`                             | `pnpm turbo run check:headers lint typecheck test --filter=web`; `pnpm --filter web test:e2e` for UI flows |
| `apps/edge-router`                     | `pnpm turbo run typecheck test --filter=edge-router`                                                       |
| `apps/mcp-server`, `apps/worker-email` | `pnpm turbo run typecheck --filter=mcp-server --filter=worker-email`                                       |
| `packages/*`                           | `pnpm verify:changed` (rebuilds the package and checks every app that imports it)                          |
| docs, skills, workflows, new apps      | `pnpm check`                                                                                               |

Single test: `pnpm --filter node-backend exec vitest run tests/auth.session.test.ts` or `-t "test name"`. `pnpm test` skips the retired `apps/admin`; avoid `pnpm -r test`, which runs its react-scripts suite.

## Quality gates

- Hooks: pre-commit = `check-env-secrets` + `check-agents` + `check-guardrails` + lint-staged Prettier + admin-panel lint when its TS is staged.
- `pnpm check` enforces: every `uses:` pinned to a commit SHA and every workflow has `permissions:`; every `apps/*` folder has a TRACKER row and a Layout line; every `active` app is in a pull-request workflow's `paths:`; no code reads `ADMIN_TOKEN`; no source file under `apps/*/src` or `packages/*/src` is git-ignored; every skill is listed below; relative Markdown links resolve; HANDOFF stays under 60 lines.
- API: `tests/routes.guards.test.ts` fails if a POST/PUT/PATCH/DELETE route has no `requirePermission`/`requireAuth`/`requireCaptcha` guard and is not on its public list. Lint runs with `--max-warnings 74` (a ratchet): lower it when you remove warnings, never raise it.
- Dependencies: `security-audit.yml` blocks a PR that leaves a critical advisory in a production dependency of a live app (`scripts/audit-gate.mjs`; advisories reachable only through a `retired` TRACKER app are listed, not blocking) and posts a full report weekly. Fix by upgrading the parent package or a `pnpm.overrides` entry.
- Tests: jest-dom matchers are registered on each app's own `expect` (`src/test/setup.ts`) with a local type bridge (`src/test/jest-dom.d.ts`); do not switch back to `import '@testing-library/jest-dom/vitest'`, which binds to whichever `vitest` pnpm hoists.
- CI: `ci-gate` is the only required check on `main`; it waits for every other check on the PR ([ADR-0004](docs/adr/0004-branch-protection-with-one-ci-gate-check.md)). A job named `... (Advisory)` never blocks. A new workflow is covered automatically.
- New app: add a row to [docs/TRACKER.md](docs/TRACKER.md), a line to Layout above, and its path to a pull-request workflow (or extend `api.yml`); `pnpm check` tells you what is missing.
- Workflows: pin every `uses:` to a full commit SHA with a `# vX` comment, and set `permissions:` to the minimum (default `contents: read`).
- Branches: feature branch off `develop`, PR into `develop`; `main` only through a PR with a green `ci-gate`. A push to `main` deploys production.

## Non-negotiable rules

1. **No static admin tokens.** `ADMIN_TOKEN` and `ENABLE_LEGACY_ADMIN_TOKEN` are removed from code ([ADR-0001](docs/adr/0001-operators-google-only-no-static-admin-token.md)). Operators sign in with Google; the API accepts only signed JWTs. Never reintroduce a shared-secret bypass, a token exchange, or a fallback signing secret.
2. Never read, print, commit or paste `.env` values or secrets. Placeholders only in `.env.example`; see [docs/SECRETS.md](docs/SECRETS.md).
3. Never deploy (`*:deploy:*`, `fly deploy`, `wrangler deploy`) or push to `main` unless the user asks in this session.
4. Never skip, delete or loosen a failing test, lint rule or budget to make a gate green. Fix the cause or ask.
5. Never weaken branch protection, `ci-gate.yml`, `repo-checks.yml` (env-secret scan) or workflow `permissions:`.
6. Every bug fix gets a regression test; every guarded API action maps to exactly one permission (Operator, Role, Permission; say "Operator", not "admin user").

## Coding standards

- Shared data shapes live in `packages/types`; never duplicate interfaces in `apps/`.
- API query endpoints use `sanitizeMongoFilter` with an explicit `allowedFilterFields` allowlist. Validate input with the schemas in `apps/api/src/validation/`.
- Mutations are idempotent; propagate `X-Request-Id` and `X-Idempotency-Key`. Heavy side effects (email) go through the queue or a circuit breaker, not inline.
- JWT: `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`, short-lived access tokens with rotation.
- Redis-backed rate limiting in stage and production. Graceful shutdown on `SIGTERM`/`SIGINT` closes DB connections and flushes Sentry.
- Web: Server Components by default; `'use client'` only for state, browser events or window APIs; fetch on the server; Radix UI + Tailwind. Follow [web-portal-standards](.agents/skills/web-portal-standards/SKILL.md) for any `apps/web` change.
- Tests assert deterministic behaviour against seeded in-memory MongoDB or clean mocks. Never `expect([200, 500]).toContain(status)`.
- TypeScript strict; Prettier (`.prettierrc`) is the only formatter.

## Skills in this repo

Skills live in [.agents/skills/](.agents/skills/) (`.claude/skills` is a symlink to it); the playbook is [docs/CLAUDE_SKILLS_GUIDE.md](docs/CLAUDE_SKILLS_GUIDE.md). If your harness has no skills, open the `SKILL.md` and follow it by hand. `pnpm check:agents` fails if a skill is missing here.

| Group              | Use when                                                                           | Skills                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Route and plan     | Unsure which skill fits; turn a request into a spec, then ordered tickets          | [ask-rohan](.agents/skills/ask-rohan/SKILL.md), [wayfinder](.agents/skills/wayfinder/SKILL.md), [to-spec](.agents/skills/to-spec/SKILL.md), [to-tickets](.agents/skills/to-tickets/SKILL.md), [to-questionnaire](.agents/skills/to-questionnaire/SKILL.md), [triage](.agents/skills/triage/SKILL.md), [chief-of-staff](.agents/skills/chief-of-staff/SKILL.md)                                                                                                                                                                                                                 |
| Clarify and design | Stress-test an idea, name things, design modules, record an ADR                    | [grill-me](.agents/skills/grill-me/SKILL.md), [grilling](.agents/skills/grilling/SKILL.md), [grill-with-docs](.agents/skills/grill-with-docs/SKILL.md), [domain-modeling](.agents/skills/domain-modeling/SKILL.md), [codebase-design](.agents/skills/codebase-design/SKILL.md), [software-factory](.agents/skills/software-factory/SKILL.md), [loop-me](.agents/skills/loop-me/SKILL.md), [prototype](.agents/skills/prototype/SKILL.md), [research](.agents/skills/research/SKILL.md), [wait-what](.agents/skills/wait-what/SKILL.md), [teach](.agents/skills/teach/SKILL.md) |
| Build              | Implement behaviour test-first; any `apps/web` change follows web-portal-standards | [tdd](.agents/skills/tdd/SKILL.md), [implement](.agents/skills/implement/SKILL.md), [implement-spec](.agents/skills/implement-spec/SKILL.md), [web-portal-standards](.agents/skills/web-portal-standards/SKILL.md), [wizard](.agents/skills/wizard/SKILL.md)                                                                                                                                                                                                                                                                                                                   |
| Review and fix     | Root cause plus regression test; review before a PR; refactor seams                | [diagnosing-bugs](.agents/skills/diagnosing-bugs/SKILL.md), [code-review](.agents/skills/code-review/SKILL.md), [pr](.agents/skills/pr/SKILL.md), [improve-codebase-architecture](.agents/skills/improve-codebase-architecture/SKILL.md), [retro](.agents/skills/retro/SKILL.md)                                                                                                                                                                                                                                                                                               |
| Context            | End a session or hand work to another agent (then update HANDOFF)                  | [handoff](.agents/skills/handoff/SKILL.md), [claude-handoff](.agents/skills/claude-handoff/SKILL.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Repo setup         | Hooks and module boundaries; block destructive git commands                        | [setup-pre-commit](.agents/skills/setup-pre-commit/SKILL.md), [setup-ts-deep-modules](.agents/skills/setup-ts-deep-modules/SKILL.md), [git-guardrails-claude-code](.agents/skills/git-guardrails-claude-code/SKILL.md)                                                                                                                                                                                                                                                                                                                                                         |
| Writing            | Docs and agent-facing text                                                         | [writing-for-agents](.agents/skills/writing-for-agents/SKILL.md), [writing-fragments](.agents/skills/writing-fragments/SKILL.md), [writing-beats](.agents/skills/writing-beats/SKILL.md), [writing-shape](.agents/skills/writing-shape/SKILL.md)                                                                                                                                                                                                                                                                                                                               |

## Writing style

Short sentences, concrete nouns, numbers over adjectives. No marketing words. Relative links for files in this repo.
