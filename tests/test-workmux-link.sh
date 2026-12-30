#!/usr/bin/env bash
# Tests loadouts/workmux/.loadout/link.ts: links brew's workmux into
# ~/.local/bin/workmux, repairs a stale symlink, refuses to overwrite a regular
# file, and fails if brew's binary is missing.
# Run: tests/test-workmux-link.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO/loadouts/workmux/.loadout/link.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT

lib="$WORK/repo/loadouts/homebrew/home/private_dot_local/lib"
mkdir -p "$lib" "$WORK/brew/bin"
echo "BREW_PREFIX=$WORK/brew" > "$lib/brew-prefix.sh"
printf '#!/bin/sh\nexit 0\n' > "$WORK/brew/bin/workmux"
chmod +x "$WORK/brew/bin/workmux"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }

run() {
  HOME="$WORK/home" LOADOUT_REPO="$WORK/repo" \
    loadout bun "$REPO/tests/run-module.ts" "$SCRIPT" "$@" > "$WORK/out" 2>&1 < /dev/null
}

mkdir -p "$WORK/home"
run check; eq $? 1 "missing link: check says no"
run install; eq $? 0 "install: succeeds" || cat "$WORK/out"
eq "$(readlink "$WORK/home/.local/bin/workmux")" "$WORK/brew/bin/workmux" "install: links workmux into local bin"
run check; eq $? 0 "linked: check says yes"

rm "$WORK/home/.local/bin/workmux"
ln -s "$WORK/old-workmux" "$WORK/home/.local/bin/workmux"
run check; eq $? 1 "stale link: check says no"
run install; eq $? 0 "stale link: install succeeds"
eq "$(readlink "$WORK/home/.local/bin/workmux")" "$WORK/brew/bin/workmux" "stale link: repaired"
run check; eq $? 0 "repaired link: check says yes"

rm "$WORK/home/.local/bin/workmux"
echo keep > "$WORK/home/.local/bin/workmux"
run install; eq "$(( $? != 0 ))" 1 "regular file: install fails"
grep -q 'refusing to replace non-symlink' "$WORK/out" && ok "regular file: clear error" || bad "regular file: clear error"
eq "$(cat "$WORK/home/.local/bin/workmux")" keep "regular file: preserved"

rm -f "$WORK/home/.local/bin/workmux" "$WORK/brew/bin/workmux"
run install; eq "$(( $? != 0 ))" 1 "missing brew binary: install fails"
grep -q 'workmux is missing' "$WORK/out" && ok "missing brew binary: clear error" || bad "missing brew binary: clear error"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
