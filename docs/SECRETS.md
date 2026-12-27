# Secrets runbook

Real values never go in git. They live in one vault, and each host gets a copy pushed by a command. Git holds names only.

## Where things live

| What                        | Where                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Source of truth             | Bitwarden (free tier): one secure note per app and environment, e.g. `rohan-api / stage`, `rohan-api / prod` |
| Names of every variable     | `apps/api/.env.example` (committed, no values)                                                               |
| Public config (not secrets) | `apps/*/.env.production`, `.env.stage`, `apps/web/.env`: `NEXT_PUBLIC_*`, `VITE_*`, origins, ports           |
| API runtime (Fly.io)        | Fly secrets for `rohan-backend-api` (prod) and `rohan-backend-api-stage` (stage)                             |
| Workers (email, edge)       | `wrangler secret` per Worker, `-stage` suffix for stage                                                      |
| CI deploys                  | GitHub Environments `stage` and `production`                                                                 |
| Local dev                   | `apps/api/.env` (git-ignored) copied from the stage vault item, never from production                        |

The Docker image excludes `apps/api/.env*` (`.dockerignore`), so production never reads a file: it reads Fly secrets.

## Rules

1. **Stage and production use different values.** Leaking stage must not expose production.
2. **Smallest scope.** The stage Mongo user reaches only the stage database. R2 and Cloudflare tokens get only the permissions the app needs.
3. **No secret in a tracked file.** `scripts/check-env-secrets.mjs` runs in the pre-commit hook and in the `Secret guard` workflow (`ci-gate` waits for it). It prints names, never values.
4. **Public is not secret.** `NEXT_PUBLIC_*`, `VITE_*`, `GOOGLE_CLIENT_ID`, Turnstile _site_ key and Sentry DSN ship to browsers by design.
5. **Back up the vault, not the repo.** Keep the Bitwarden recovery code and master password on paper, offline.

## Bitwarden setup (free tier, once)

1. Create an account at bitwarden.com. Use a long unique master password. Write it down and keep the paper offline.
2. Turn on two-step login with an authenticator app (not SMS). Save the **recovery code** offline. Without the master password and the recovery code, nothing can be recovered.
3. Create one **secure note** per environment: `rohan-api / stage` and `rohan-api / prod`. The note text is plain dotenv lines, one `NAME=value` per line, with the names from `apps/api/.env.example`.
4. Never reuse a value between the stage and prod notes.
5. Install the CLI: `brew install bitwarden-cli`, then `bw login` once.

Each terminal session: `export BW_SESSION="$(bw unlock --raw)"`. Lock again with `bw lock`.

## Local setup from the vault

Local development uses the **stage** note, never prod:

```bash
export BW_SESSION="$(bw unlock --raw)"
scripts/env-from-bitwarden.sh "rohan-api / stage" apps/api/.env
```

It writes `apps/api/.env` with mode 600, refuses to overwrite without `--force`, and prints variable names only. The API will not start without the four `CLOUDFLARE_R2_*` variables and a Mongo URI; everything else in the example can stay blank until you use that feature. For the web app, copy `apps/web/.env.example` to `apps/web/.env.local` (public values only).

## Get a value back later

- Open the Bitwarden note (`rohan-api / stage`) and copy the variable.
- For local dev: run `scripts/env-from-bitwarden.sh` (above), or paste the stage values into `apps/api/.env` (mode 600).
- To see what a host currently has (names only): `fly secrets list -a rohan-backend-api-stage`.

Look notes up by **exact name**. `bw get notes "<name>"` searches loosely: `"rohan-api / prod"` also matched `"rohan-api / stage"`, and a production import once ran against stage. `scripts/bw-item-id.sh "<name>"` prints the id of the one item with exactly that name and fails, listing the candidates, when there are none or several. `env-from-bitwarden.sh`, `bw-set-secret.py` and `with-api-env.mjs` use it. Keep exactly one note per name; a note without a `MONGODB_URI=` line is fixed with `python3 scripts/bw-set-secret.py "rohan-api / prod" --set MONGODB_URI` (hidden prompt).

## Run a command against stage or production data

`scripts/with-api-env.mjs` loads `MONGODB_URI` from `rohan-api / <env>` into one command only (no file, nothing in the shell). It prints the target with the password masked, refuses a Mongo user that does not belong to the environment (stage users contain `stage`, production users must not), and asks you to type `prod` before production.

```bash
export BW_SESSION="$(bw unlock --raw)"
pnpm learning:import:stage --apply     # Learning import into stage
pnpm learning:import:prod --apply      # then production (confirms first)
node scripts/with-api-env.mjs stage -- <any command that reads MONGODB_URI>
```

## Push values to a host

Write the note to a temporary file with mode 600, dry-run first, then apply, then delete the file.

```bash
(umask 077; bw get notes "$(scripts/bw-item-id.sh 'rohan-api / stage')" > /tmp/api.stage.env)
scripts/sync-secrets.sh --target fly --env stage --file /tmp/api.stage.env           # names only
scripts/sync-secrets.sh --target fly --env stage --file /tmp/api.stage.env --apply
shred -u /tmp/api.stage.env 2>/dev/null || rm -P /tmp/api.stage.env              # macOS: rm -P
```

`--target cloudflare --worker <name>` and `--target github` work the same way. The scripts were syntax-checked, and `sync-secrets.sh` was only dry-run; `env-from-bitwarden.sh`, `bw-item-id.sh` and `with-api-env.mjs` are tested with a stand-in `bw` (`pnpm test:scripts`, also in `repo-checks.yml`), not a real vault. Try `--apply` on stage first, and check `bw get notes`, `wrangler secret bulk` and `gh secret set` against current docs.

## Rotation checklist (the old values were public in git history until 2026-12-20)

Rotate everything in the old `apps/api/.env`, stage and production, then store the new values in the vault and push them to the hosts.

| Variable                                             | How to rotate                                                                                          |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `MONGODB_URI`                                        | Atlas: change the database user's password (or create a new user), update the URI, delete the old user |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`            | `openssl rand -base64 48` for each. Everyone is signed out, which is expected                          |
| `ADMIN_TOKEN`, `ENABLE_LEGACY_ADMIN_TOKEN`           | Removed from the code (ADR-0001). Delete both from every host and from the vault                       |
| `EMAIL_PASS`                                         | Revoke the app password at the mail provider and create a new one                                      |
| `TURNSTILE_SECRET_KEY`                               | Cloudflare dashboard: Turnstile, rotate the secret key                                                 |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` | Cloudflare: R2 API tokens, create a new token scoped to the bucket, delete the old one                 |
| `CLOUDFLARE_QUEUE_TOKEN`                             | Cloudflare: API tokens, create a Queues-scoped token, delete the old one                               |
| `GITHUB_DISPATCH_TOKEN`                              | GitHub: fine-grained token, Actions read/write on the three site repos only; revoke the old one        |

Order: create the new value, update the host, deploy and check `/health`, then revoke the old value.

## After rotating

- The old values are dead, so the leak in git history stops mattering. Purging history (`git filter-repo --path apps/api/.env --invert-paths`, then a force push) is optional and needs everyone to re-clone. Do it only if you want the file gone from the public history.
- GitHub secret scanning has open alerts for this repo: close them as "revoked" once rotated.

## Adding a new variable

1. Add the name (no value) to `apps/api/.env.example` with a comment.
2. Add the value to the stage and prod vault items.
3. Push it with `scripts/sync-secrets.sh`, then deploy.
