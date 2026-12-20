#!/usr/bin/env bash
# Push secrets from a dotenv file (exported from your vault) to a host. Values are never printed.
#
#   op run --env-file=… -- …            # or: bw / doppler / infisical export to a temp file
#   scripts/sync-secrets.sh --target fly --env stage --file /path/to/api.stage.env           # dry run
#   scripts/sync-secrets.sh --target fly --env stage --file /path/to/api.stage.env --apply
#
# Targets: fly (apps/api), cloudflare (a Worker; needs --worker NAME), github (repo Environment).
# Dry run is the default and lists variable NAMES only. See docs/SECRETS.md.
set -euo pipefail

target="" envname="" file="" worker="" apply=0
repo="${GITHUB_REPOSITORY:-RohanGau/rohan-fullstack-lab}"
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="$2"; shift 2 ;;
    --env) envname="$2"; shift 2 ;;
    --file) file="$2"; shift 2 ;;
    --worker) worker="$2"; shift 2 ;;
    --repo) repo="$2"; shift 2 ;;
    --apply) apply=1; shift ;;
    -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

[ -n "$target" ] && [ -n "$envname" ] && [ -f "$file" ] || { echo "need --target, --env and an existing --file (see --help)" >&2; exit 2; }
case "$envname" in stage|production) ;; *) echo "--env must be stage or production" >&2; exit 2 ;; esac
# Refuse world-readable files: a secrets file should be mode 600.
perm=$(stat -f '%Lp' "$file" 2>/dev/null || stat -c '%a' "$file")
case "$perm" in 600|400) ;; *) echo "refusing: $file is mode $perm, run: chmod 600 \"$file\"" >&2; exit 1 ;; esac

names=$(grep -E '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' "$file" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/=.*//')
count=$(printf '%s\n' "$names" | grep -c . || true)
echo "target=$target env=$envname vars=$count (names only):"
printf '%s\n' "$names" | sed 's/^/  /'

if [ "$apply" -ne 1 ]; then echo "dry run: nothing changed. Re-run with --apply."; exit 0; fi

case "$target" in
  fly)
    app="rohan-backend-api"; [ "$envname" = stage ] && app="rohan-backend-api-stage"
    echo "importing into Fly app $app"
    fly secrets import -a "$app" < "$file" ;;
  cloudflare)
    [ -n "$worker" ] || { echo "--worker NAME is required for cloudflare" >&2; exit 2; }
    name="$worker"; [ "$envname" = stage ] && name="$worker-stage"
    echo "bulk-putting into Worker $name"
    npx wrangler secret bulk "$file" --name "$name" ;;
  github)
    echo "setting GitHub Environment secrets in $repo ($envname)"
    gh secret set -R "$repo" --env "$envname" -f "$file" ;;
  *) echo "unknown target: $target" >&2; exit 2 ;;
esac
echo "done."
