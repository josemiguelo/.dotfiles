#!/usr/bin/env bash
# Tests loadouts/antigravity/.loadout/agy-settings.ts in a throwaway $HOME:
# what counts as set, that install keeps every other key, and that it refuses
# invalid JSON or a file that isn't a JSON object. Run: tests/test-agy-settings.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/antigravity/.loadout/agy-settings.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
SETTINGS="$HOME/.gemini/antigravity-cli/settings.json"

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
eq "$(key .enableTerminalSandbox)" "false" "no file: install writes the key"
run check; eq $? 0 "after install: check says yes"
run install; eq $? 0 "second install is a no-op"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"
echo '{"altScreenMode":"always"}' > "$SETTINGS"
run check; eq $? 1 "missing key: check says no"
run install; eq $? 0 "missing key: install adds it"
eq "$(key .enableTerminalSandbox)" "false" "missing key: written"
eq "$(key .altScreenMode)" '"always"' "missing key: other keys are kept"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"
echo '{"altScreenMode":"always","enableTerminalSandbox":true,"model":"neon"}' > "$SETTINGS"
run check; eq $? 1 "true value: check says no"
run install; eq $? 0 "true value: install updates"
eq "$(key .enableTerminalSandbox)" "false" "true value: replaced"
eq "$(key '{altScreenMode,model}')" '{"altScreenMode":"always","model":"neon"}' "the other keys are kept"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '[1,2]' > "$SETTINGS"
run install; eq $? 1 "not an object: refused"
eq "$(cat "$SETTINGS")" "[1,2]" "not an object: the file is left alone"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '{bad' > "$SETTINGS"
run install; eq $? 1 "invalid JSON: refused"
eq "$(cat "$SETTINGS")" "{bad" "invalid JSON: the file is left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
