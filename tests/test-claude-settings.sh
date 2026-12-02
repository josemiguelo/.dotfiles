#!/usr/bin/env bash
# Tests loadouts/claude/.loadout/claude-settings.ts in a throwaway $HOME: what
# counts as set, that install keeps every other key, and that it refuses a
# file that isn't a JSON object. Run: tests/test-claude-settings.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/claude/.loadout/claude-settings.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
SETTINGS="$HOME/.claude/settings.json"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" > "$WORK/out" 2>&1 < /dev/null; }
key() { jq -c "$1" "$SETTINGS"; }
reset() { rm -rf "$HOME"; mkdir -p "$HOME"; }

reset
run check; eq $? 1 "no file: check says no"
run install; eq $? 0 "no file: install works"
eq "$(key .cleanupPeriodDays)" "180" "no file: install writes the key"
run check; eq $? 0 "after install: check says yes"

reset; mkdir -p "$HOME/.claude"
echo '{"theme":"dark","cleanupPeriodDays":30,"hooks":{"Stop":[]}}' > "$SETTINGS"
run check; eq $? 1 "another value: check says no"
run install
eq "$(key .cleanupPeriodDays)" "180" "another value: replaced"
eq "$(key '{theme,hooks}')" '{"theme":"dark","hooks":{"Stop":[]}}' "the other keys are kept"

reset; mkdir -p "$HOME/.claude"; echo '[1,2]' > "$SETTINGS"
run install; eq $? 1 "not an object: refused"
eq "$(cat "$SETTINGS")" "[1,2]" "not an object: the file is left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
