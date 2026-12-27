#!/usr/bin/env bash
# Write a local dotenv file from a Bitwarden secure note. Values are never printed.
#
#   brew install bitwarden-cli && bw login          # once
#   export BW_SESSION="$(bw unlock --raw)"          # per terminal session
#   scripts/env-from-bitwarden.sh "rohan-api / stage" apps/api/.env
#
# The note's text must be plain NAME=value lines (dotenv). Use the stage note for local dev.
# Refuses to overwrite an existing file unless --force. The file is created with mode 600.
set -euo pipefail

force=0 args=()
for a in "$@"; do case "$a" in --force) force=1 ;; -h|--help) sed -n '2,9p' "$0"; exit 0 ;; *) args+=("$a") ;; esac; done
[ "${#args[@]}" -eq 2 ] || { echo "usage: $0 \"<note name>\" <output file> [--force]" >&2; exit 2; }
note="${args[0]}" out="${args[1]}"

command -v bw >/dev/null || { echo "bw not found: brew install bitwarden-cli" >&2; exit 1; }
[ -n "${BW_SESSION:-}" ] || { echo "vault is locked: export BW_SESSION=\"\$(bw unlock --raw)\"" >&2; exit 1; }
if [ -e "$out" ] && [ "$force" -ne 1 ]; then echo "refusing: $out exists (use --force; it is overwritten, not merged)" >&2; exit 1; fi

tmp="$(umask 077; mktemp "${out}.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
id="$("$(dirname "$0")/bw-item-id.sh" "$note")"  # exact name; `bw get` alone matches loosely
bw get notes "$id" > "$tmp"
grep -qE '^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*=' "$tmp" || { echo "note \"$note\" has no NAME=value lines" >&2; exit 1; }
chmod 600 "$tmp"
mv "$tmp" "$out"; trap - EXIT
echo "wrote $out ($(grep -cE '^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*=' "$out") variables, mode 600). Names only:"
grep -E '^[[:space:]]*[A-Za-z_]' "$out" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/=.*//' | sed 's/^/  /'
