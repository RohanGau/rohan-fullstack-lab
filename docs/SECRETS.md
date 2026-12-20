# Secrets runbook

Real values never go in git. They live in one vault, and each host gets a copy pushed by a command. Git holds names only.

## Where things live

| What                        | Where                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| Source of truth             | Your password manager (one item per app and environment, e.g. `rohan-api / stage`, `rohan-api / prod`) |
| Names of every variable     | `apps/api/.env.example` (committed, no values)                                                         |
| Public config (not secrets) | `apps/*/.env.production`, `.env.stage`, `apps/web/.env`: `NEXT_PUBLIC_*`, `VITE_*`, origins, ports     |
| API runtime (Fly.io)        | Fly secrets for `rohan-backend-api` (prod) and `rohan-backend-api-stage` (stage)                       |
| Workers (email, edge)       | `wrangler secret` per Worker, `-stage` suffix for stage                                                |
| CI deploys                  | GitHub Environments `stage` and `production`                                                           |
| Local dev                   | `apps/api/.env` (git-ignored) copied from the stage vault item, never from production                  |

The Docker image excludes `apps/api/.env*` (`.dockerignore`), so production never reads a file: it reads Fly secrets.

## Rules

1. **Stage and production use different values.** Leaking stage must not expose production.
2. **Smallest scope.** The stage Mongo user reaches only the stage database. R2 and Cloudflare tokens get only the permissions the app needs.
3. **No secret in a tracked file.** `scripts/check-env-secrets.mjs` runs in the pre-commit hook and in the `Secret guard` workflow (`ci-gate` waits for it). It prints names, never values.
4. **Public is not secret.** `NEXT_PUBLIC_*`, `VITE_*`, `GOOGLE_CLIENT_ID`, Turnstile _site_ key and Sentry DSN ship to browsers by design.
5. **Back up the vault, not the repo.** Keep the vault's recovery method (emergency kit or recovery key) offline.

## Get a value back later

- Open the vault item (`rohan-api / stage`) and copy the variable.
- For local dev: paste the stage items into `apps/api/.env` (mode 600). Or run through your vault CLI so nothing touches disk, e.g. `op run --env-file=… -- pnpm dev` or `doppler run -- pnpm dev`.
- To see what a host currently has (names only): `fly secrets list -a rohan-backend-api-stage`.

## Push values to a host

Export the item to a temporary file with mode 600, dry-run first, then apply, then delete the file.

```bash
chmod 600 /path/to/api.stage.env
scripts/sync-secrets.sh --target fly --env stage --file /path/to/api.stage.env           # names only
scripts/sync-secrets.sh --target fly --env stage --file /path/to/api.stage.env --apply
shred -u /path/to/api.stage.env 2>/dev/null || rm -P /path/to/api.stage.env              # macOS: rm -P
```

`--target cloudflare --worker <name>` and `--target github` work the same way. The script was syntax-checked and dry-run only; test `--apply` on stage first, and check `wrangler secret bulk` and `gh secret set --env-file` against current docs.

## Rotation checklist (the old values were public in git history until 2026-12-20)

Rotate everything in the old `apps/api/.env`, stage and production, then store the new values in the vault and push them to the hosts.

| Variable                                             | How to rotate                                                                                             |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`                                        | Atlas: change the database user's password (or create a new user), update the URI, delete the old user    |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`            | `openssl rand -base64 48` for each. Everyone is signed out, which is expected                             |
| `ADMIN_TOKEN`, `ENABLE_LEGACY_ADMIN_TOKEN`           | Retire it (ADR-0001 says the static admin credential is removed). Set the flag to `false`, drop the value |
| `EMAIL_PASS`                                         | Revoke the app password at the mail provider and create a new one                                         |
| `TURNSTILE_SECRET_KEY`                               | Cloudflare dashboard: Turnstile, rotate the secret key                                                    |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` | Cloudflare: R2 API tokens, create a new token scoped to the bucket, delete the old one                    |
| `CLOUDFLARE_QUEUE_TOKEN`                             | Cloudflare: API tokens, create a Queues-scoped token, delete the old one                                  |

Order: create the new value, update the host, deploy and check `/health`, then revoke the old value.

## After rotating

- The old values are dead, so the leak in git history stops mattering. Purging history (`git filter-repo --path apps/api/.env --invert-paths`, then a force push) is optional and needs everyone to re-clone. Do it only if you want the file gone from the public history.
- GitHub secret scanning has open alerts for this repo: close them as "revoked" once rotated.

## Adding a new variable

1. Add the name (no value) to `apps/api/.env.example` with a comment.
2. Add the value to the stage and prod vault items.
3. Push it with `scripts/sync-secrets.sh`, then deploy.
