---
status: accepted
---

# Learning content lives in the API; code and visualizers stay in git

The three learning sites ([js-fundamentals](https://github.com/RohanGau/js-fundamentals) at `/js/`, [data-structure-and-algorithm](https://github.com/RohanGau/data-structure-and-algorithm) at `/dsa/`, [frontend-architecture-lab](https://github.com/RohanGau/frontend-architecture-lab) at `/lab/`, [ADR-0002](0002-multi-repo-verticals-composed-at-the-edge.md)) keep their titles, order and progress in a Markdown table (`docs/TRACKER.md`), their notes next to the code, and the architecture curriculum in a 67 KB text file. Every edit is a commit in one of three repos. We want to edit that content from the admin panel, publish it on purpose, and roll it back.

Decision:

- One **Learning** module in `apps/api` serves all three sites (`/api/v1/learning`), not three sets of endpoints. Shapes live in `packages/types/src/learning`, constants in `packages/constants/src/learning`.
- **Moves to MongoDB**: titles, groups, order, tags, progress, problem statements and approach notes (Markdown sections), the architecture curriculum, glossary, practice steps with evidence, and personal notes.
- **Stays in git**: solution code, tests, demos, HTML visualizers, ADRs, conventions and agent docs. CI type-checks and tests the code where it lives. Each site joins code to content by a stable key, the folder path (`core/throttle`, `linked-list/reverse/pointer`, `component-design`).
- Visualizers stay in git for security: they run scripts on `rohangautam.dev`, the same origin as `/admin/`. An editable visualizer could read the Operator's refresh token. For the same reason, sites must render Markdown from the API with raw HTML escaped.
- Model: `LearningTrack` (`js`, `dsa`, `architecture`, plus ordered groups), `LearningItem` (unique on track + key; `version` for optimistic concurrency) and `LearningRelease` (a numbered snapshot of one track's published items). The snapshot JSON is written once to R2 (`<prefix>/<track>/releases/<number>.json`; the prefix is `LEARNING_RELEASE_PREFIX`, default `learning`, so stage and production can share a bucket under different prefixes) and recorded in MongoDB with its SHA-256. Rolling back points the track at an older number; no snapshot is rewritten.
- Permissions: `learning:read`, `learning:create`, `learning:update`, `learning:delete`, `learning:release`. A one-off data migration grants them to the existing `admin` and `content_manager` Roles, because boot never rewrites an existing Role's Permissions.
- Saving with an out-of-date `version` returns 409 with the current version; nothing is overwritten.
- CI reports which code folders exist and whether their tests pass (`POST /api/v1/learning/ci/code-report`), signed in with a short-lived GitHub Actions OIDC token. No stored secret is involved, so [ADR-0001](0001-operators-google-only-no-static-admin-token.md) still holds. Only `RohanGau/js-fundamentals` (→ `js`) and `RohanGau/data-structure-and-algorithm` (→ `dsa`) on `main` or `develop` are accepted. A `js` or `dsa` item can be marked `done` only while the latest report says its tests pass.
- Sites read the current release **at build time**, once their GitHub Environment sets `LEARNING_USE_RELEASE=true`; `LEARNING_API_URL` alone only turns on the CI code report, so imported items can be reviewed before release 1. Publishing or rolling back starts the track repo's `ci.yml` with `workflow_dispatch` (input `learning`, the reason) on `LEARNING_REBUILD_REF` (`main` from production, `develop` from stage). The token needs only Actions read and write, so a leaked one cannot push code. CI fetches the release once and builds `verify`, `vitals` and `deploy` from that same file, with retries while the API wakes. Browsers never call the API for learning content.
- **Unfinished edits never ship.** Content fields (`LEARNING_CONTENT_FIELDS`) saved on a published item, or on any item that already has pending edits, go to `pendingEdits` (so an older edit can never overwrite newer text on Apply); a release keeps the published text until an Operator applies them (`POST /items/:id/edits/apply`) or discards them (`DELETE /items/:id/edits`). Group, order, progress, status and `needsReview` apply at once. The release preview lists items with pending edits.
- **Imported items need review.** Every item the importer creates or changes gets `needsReview: true`; a release shows such an item's `done` as `in_progress` until an Operator clears the flag, which for `js` and `dsa` needs a passing CI report. Known-buggy solutions are therefore never published as done just because their tracker row said so.
- **History.** Every update, delete, apply, discard and import first writes a `LearningItemRevision` with the earlier values of the changed fields (removed again if the change then loses the version check) (`GET /items/:id/revisions`, newest 50). CI code reports are in the audit log as `github-actions:<repo>`.

## Considered Options

- **Code in the admin panel too**: rejected; solutions would need a second way to type-check and test them.
- **Browsers fetch content from the API at runtime**: rejected; the API stops when idle on Fly, `/api` responses are `no-store`, and DSA's LCP is already about 1,980 ms of its 2,500 ms budget. The cost of build-time reads is that edits go live after a CI run (minutes), not instantly.
- **Three modules, one per site**: rejected; the three share 90% of their fields and all of their workflow (edit, review, release, roll back).
- **Keep content in git, edit through the GitHub API from the panel**: rejected; it needs a stored GitHub token in the panel or the API and gives no draft state or atomic release.

## Consequences

- Fixed before this module was built, so it does not copy them: anonymous blog reads returned drafts (`GET /blogs` without a `status` filter and `GET /blogs/:id`); list endpoints had no maximum page size (now 100, `LIST_MAX_PAGE_SIZE`).
- The importer (`pnpm --filter node-backend learning:import`) reads the three sibling repos and upserts by track + key. It is repeatable: unchanged items keep their version. It fails if any tracker row, note or section does not round-trip exactly. `--apply` refuses a track that already has a release, so a re-import cannot overwrite admin edits; `--force` overrides that, and the overwritten values stay in the revisions.
- Switch-over order: architecture first (no runnable code), then DSA, then JS. Each repo keeps building from its files until its loader reads a release. The old notes and curriculum files are removed only after that repo has shipped from a release. The status rows of `docs/TRACKER.md` in JS and DSA stay in git: each repo's `gate.mjs` reads them to decide which tests block (a missing row means `wip`, which never blocks), and `gate.mjs check` fails when there are none.
- New API configuration: `LEARNING_OIDC_AUDIENCE` (default `https://api.rohangautam.dev/learning`) and, for rebuilds, `GITHUB_DISPATCH_TOKEN` and `LEARNING_REBUILD_REF`. Without the token a release still succeeds and reports `rebuild: "skipped"`.
