#!/usr/bin/env python3
"""Update one or more KEY=value lines inside a Bitwarden secure note.

Never prints secret values, never uses the clipboard, and never passes values
as command-line arguments.

Usage:
  export BW_SESSION="$(bw unlock --raw)"
  python3 scripts/bw-set-secret.py "rohan-api / stage" --rotate-jwt
  python3 scripts/bw-set-secret.py "rohan-api / stage" --set MONGODB_URI
  python3 scripts/bw-set-secret.py "rohan-api / stage" --set EMAIL_PASS TURNSTILE_SECRET_KEY
"""
import argparse
import getpass
import json
import os
import re
import subprocess
import sys

KEY_RE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_]\w*)=")


def bw_get_item(note_name: str) -> dict:
    # `bw get item <name>` searches loosely and can return another note; resolve the exact name.
    found = subprocess.run(
        [os.path.join(os.path.dirname(os.path.abspath(__file__)), "bw-item-id.sh"), note_name],
        capture_output=True,
        text=True,
    )
    if found.returncode != 0:
        sys.exit(found.stderr.strip())
    res = subprocess.run(
        ["bw", "get", "item", found.stdout.strip()],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        sys.exit(f"bw get item failed: {res.stderr.strip()}")
    return json.loads(res.stdout)


def bw_save_item(item: dict) -> None:
    enc = subprocess.run(
        ["bw", "encode"],
        input=json.dumps(item),
        capture_output=True,
        text=True,
        check=True,
    )
    upd = subprocess.run(
        ["bw", "edit", "item", item["id"]],
        input=enc.stdout,
        capture_output=True,
        text=True,
    )
    if upd.returncode != 0:
        sys.exit(f"bw edit item failed: {upd.stderr.strip()}")


def apply_updates(notes: str, updates: dict[str, str]) -> str:
    lines, seen = [], set()
    for line in notes.splitlines():
        m = KEY_RE.match(line)
        if m and m.group(1) in updates:
            key = m.group(1)
            lines.append(f"{key}={updates[key]}")
            seen.add(key)
        else:
            lines.append(line)
    for key, value in updates.items():
        if key not in seen:
            lines.append(f"{key}={value}")
    return "\n".join(lines) + "\n"


def generate_secret() -> str:
    return subprocess.check_output(
        ["openssl", "rand", "-base64", "48"],
        text=True,
    ).strip()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Update KEY=value entries in a Bitwarden secure note (names only in output)."
    )
    parser.add_argument("note", help='Exact Bitwarden secure note name, e.g. "rohan-api / stage"')
    parser.add_argument(
        "--rotate-jwt",
        action="store_true",
        help="Generate fresh 48-byte base64 values for JWT_ACCESS_SECRET and JWT_REFRESH_SECRET",
    )
    parser.add_argument(
        "--set",
        nargs="+",
        metavar="KEY",
        default=[],
        help="Prompt (hidden input) for new value(s) for the given variable name(s)",
    )
    args = parser.parse_args()

    if not args.rotate_jwt and not args.set:
        parser.error("provide --rotate-jwt and/or --set KEY [KEY ...]")

    if not os.environ.get("BW_SESSION"):
        sys.exit('vault is locked: run export BW_SESSION="$(bw unlock --raw)" first')

    updates: dict[str, str] = {}
    if args.rotate_jwt:
        updates["JWT_ACCESS_SECRET"] = generate_secret()
        updates["JWT_REFRESH_SECRET"] = generate_secret()

    for key in args.set:
        if not re.match(r"^[A-Za-z_]\w*$", key):
            sys.exit(f"invalid variable name: {key}")
        value = getpass.getpass(f"New value for {key} (hidden): ").strip()
        if not value:
            sys.exit(f"aborted: empty value for {key}")
        if key == "MONGODB_URI" and not value.startswith("mongodb"):
            sys.exit("aborted: MONGODB_URI must start with mongodb")
        updates[key] = value

    item = bw_get_item(args.note)
    item["notes"] = apply_updates(item.get("notes") or "", updates)
    bw_save_item(item)

    print(f'updated "{args.note}" (names only): {", ".join(sorted(updates))}')


if __name__ == "__main__":
    main()
