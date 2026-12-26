# Standing answers

Answers to questions already asked. Agents: check here before asking; add a line whenever the user answers a new one.

## People and places

- Owner: Rohan Kumar, GitHub `RohanGau`, domain `rohangautam.dev`. Sibling repos side by side in `~/work`: js-fundamentals, data-structure-and-algorithm, frontend-architecture-lab.

## Toolchain

- pnpm 12.30.1 (`packageManager`; CI and the API image read it). Workspace settings (`overrides`, `allowBuilds`) live in `pnpm-workspace.yaml`. Node 24 everywhere from `.nvmrc`: local, every workflow (`node-version-file`) and the API image (`node:24-alpine`); `engines` allows 22.19+.
- Tests: Vitest (API, admin-panel, web, edge-router), Playwright for web e2e. Formatting: Prettier with `.prettierrc` only.

## Ways of working

- Work on a feature branch off `develop`; PR into `develop`; `main` only through a PR with green `ci-gate`.
- Agents commit or push only when asked. Conventional commit messages.
- Deploys (Fly.io, Cloudflare) only when the user asks in the session.
- Do not skip or delete failing tests to make gates green.
- 2026-12-25: learning content (titles, order, progress, notes, curriculum) is edited in the admin panel and published as releases; solution code, tests and visualizers stay in git. A publish may take one CI run to go live; sites never call the API from the browser.

## Security

- 2026-12-22: `ADMIN_TOKEN` is removed entirely, not kept behind a flag. Operators sign in with Google only ([ADR-0001](../adr/0001-operators-google-only-no-static-admin-token.md)).
- Secrets live in Bitwarden and the hosts ([docs/SECRETS.md](../SECRETS.md)); agents never read or print `.env` values.
