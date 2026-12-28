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
eq "$(key '{agentMode,enableTerminalSandbox}')" '{"agentMode":"accept-edits","enableTerminalSandbox":false}' "no file: install writes the keys"
run check; eq $? 0 "after install: check says yes"
run install; eq $? 0 "second install is a no-op"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"
echo '{"altScreenMode":"always"}' > "$SETTINGS"
run check; eq $? 1 "missing keys: check says no"
run install; eq $? 0 "missing keys: install adds them"
eq "$(key '{agentMode,enableTerminalSandbox}')" '{"agentMode":"accept-edits","enableTerminalSandbox":false}' "missing keys: written"
eq "$(key .altScreenMode)" '"always"' "missing keys: other keys are kept"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"
echo '{"altScreenMode":"always","agentMode":"auto","enableTerminalSandbox":false,"model":"neon"}' > "$SETTINGS"
run check; eq $? 1 "auto mode with sandbox false: check says no"
run install; eq $? 0 "auto mode with sandbox false: install updates"
eq "$(key '{agentMode,enableTerminalSandbox}')" '{"agentMode":"accept-edits","enableTerminalSandbox":false}' "auto mode with sandbox false: replaced"
eq "$(key '{altScreenMode,model}')" '{"altScreenMode":"always","model":"neon"}' "auto mode with sandbox false: other keys are kept"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"
echo '{"altScreenMode":"always","agentMode":"accept-edits","enableTerminalSandbox":true,"model":"neon"}' > "$SETTINGS"
run check; eq $? 1 "sandbox true with accept-edits: check says no"
run install; eq $? 0 "sandbox true with accept-edits: install updates"
eq "$(key '{agentMode,enableTerminalSandbox}')" '{"agentMode":"accept-edits","enableTerminalSandbox":false}' "sandbox true with accept-edits: replaced"
eq "$(key '{altScreenMode,model}')" '{"altScreenMode":"always","model":"neon"}' "sandbox true with accept-edits: other keys are kept"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '[1,2]' > "$SETTINGS"
run install; eq $? 1 "not an object: refused"
eq "$(cat "$SETTINGS")" "[1,2]" "not an object: the file is left alone"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '{bad' > "$SETTINGS"
run install; eq $? 1 "invalid JSON: refused"
eq "$(cat "$SETTINGS")" "{bad" "invalid JSON: the file is left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
