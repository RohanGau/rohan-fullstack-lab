#!/usr/bin/env bash
# Print the id of the one Bitwarden item named exactly NAME (an id is printed back unchanged).
#
#   scripts/bw-item-id.sh "rohan-api / prod"
#
# `bw get notes "<name>"` searches loosely: "rohan-api / prod" also matched "rohan-api / stage", so
# a production import once ran against stage. This fails instead of guessing, listing the
# candidates, when no item or more than one item has exactly that name.
set -euo pipefail

name="${1:-}"
[ -n "$name" ] || { echo "usage: $0 \"<exact item name>\"" >&2; exit 2; }
if [[ "$name" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]; then
  echo "$name"
  exit 0
fi
command -v bw >/dev/null || { echo "bw not found: brew install bitwarden-cli" >&2; exit 1; }
[ -n "${BW_SESSION:-}" ] || { echo "vault is locked: export BW_SESSION=\"\$(bw unlock --raw)\"" >&2; exit 1; }

bw list items --search "$name" | BW_NAME="$name" node -e '
  let raw = "";
  process.stdin.on("data", (c) => (raw += c)).on("end", () => {
    const name = process.env.BW_NAME;
    const items = JSON.parse(raw || "[]");
    const exact = items.filter((i) => i.name === name);
    if (exact.length === 1) return console.log(exact[0].id);
    const list = (xs) => xs.map((i) => `  ${i.id}  "${i.name}"  updated ${String(i.revisionDate).slice(0, 10)}`).join("\n");
    console.error(
      exact.length === 0
        ? `no Bitwarden item is named exactly "${name}".` + (items.length ? ` Similar items:\n${list(items)}` : "")
        : `${exact.length} Bitwarden items are named exactly "${name}"; rename or delete the extras:\n${list(exact)}`
    );
    process.exit(1);
  });
'
