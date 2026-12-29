#!/usr/bin/env bash
# Tests loadouts/antigravity/.loadout/agy-settings.ts in a throwaway $HOME:
# what counts as set, that install keeps every other key and permission rule,
# and that it refuses invalid JSON or malformed permissions fields.
# Run: tests/test-agy-settings.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/antigravity/.loadout/agy-settings.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
SETTINGS="$HOME/.gemini/antigravity-cli/settings.json"

# shellcheck source=../loadouts/homebrew/home/private_dot_local/lib/brew-prefix.sh
. "$REPO/loadouts/homebrew/home/private_dot_local/lib/brew-prefix.sh"
BREW_RULE="read_file($BREW_PREFIX)"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" > "$WORK/out" 2>&1 < /dev/null; }
key() { jq -c "$1" "$SETTINGS"; }
has_allow() { jq -e --arg r "$1" '.permissions.allow | index($r) != null' "$SETTINGS" >/dev/null && ok "$2" || bad "$2 (missing $1)"; }
has_ask() { jq -e --arg r "$1" '.permissions.ask | index($r) != null' "$SETTINGS" >/dev/null && ok "$2" || bad "$2 (missing $1)"; }
reset() { rm -rf "$HOME"; mkdir -p "$HOME"; }

reset
run check; eq $? 1 "no file: check says no"
run install; eq $? 0 "no file: install works"
eq "$(key '{agentMode,enableTerminalSandbox}')" '{"agentMode":"auto","enableTerminalSandbox":true}' "no file: install writes auto + sandbox"
has_allow "$BREW_RULE" "no file: adds brew read_file rule"
has_allow "read_file($HOME/.config/herdr-app)" "no file: adds herdr-app config read_file rule"
has_allow "read_file($HOME/.config/herdr-core)" "no file: adds herdr-core config read_file rule"
has_allow "write_file($HOME/.local/share/loadout/bin)" "no file: adds loadout bun dir write_file rule"
has_allow "command(hc)" "no file: adds hc allow rule"
has_allow "command(herdr-app)" "no file: adds herdr-app allow rule"
has_ask "command(hc server stop)" "no file: adds hc server stop ask guard"
has_ask "command(hc server restart)" "no file: adds hc server restart ask guard"
if [[ "$(uname -s)" == "Linux" ]]; then
  has_allow "read_file($HOME/.local/share/herdr-app)" "linux: adds herdr-app read_file rule"
fi
run check; eq $? 0 "after install: check says yes"
COUNT="$(key '.permissions.allow | length')"
ASK_COUNT="$(key '.permissions.ask | length')"
run install; eq $? 0 "second install is a no-op"
eq "$(key '.permissions.allow | length')" "$COUNT" "second install adds no duplicate allow rules"
eq "$(key '.permissions.ask | length')" "$ASK_COUNT" "second install adds no duplicate ask rules"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"
echo '{"altScreenMode":"always","agentMode":"accept-edits","enableTerminalSandbox":false,"model":"neon","permissions":{"allow":["command(custom)"],"ask":["command(rm -rf)"],"deny":["command(sudo)"]}}' > "$SETTINGS"
run check; eq $? 1 "accept-edits + sandbox false: check says no"
run install; eq $? 0 "accept-edits + sandbox false: install updates"
eq "$(key '{agentMode,enableTerminalSandbox}')" '{"agentMode":"auto","enableTerminalSandbox":true}' "accept-edits + sandbox false: replaced"
eq "$(key '{altScreenMode,model}')" '{"altScreenMode":"always","model":"neon"}' "other top-level keys kept"
has_allow "command(custom)" "existing allow rule kept"
has_ask "command(rm -rf)" "existing ask rule kept"
has_ask "command(hc server stop)" "hc server stop ask guard merged"
has_ask "command(hc server restart)" "hc server restart ask guard merged"
eq "$(key '.permissions.deny')" '["command(sudo)"]' "existing deny rules kept"
run check; eq $? 0 "after merge: check says yes"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '[1,2]' > "$SETTINGS"
run install; eq $? 1 "not an object: refused"
eq "$(cat "$SETTINGS")" "[1,2]" "not an object: the file is left alone"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '{bad' > "$SETTINGS"
run install; eq $? 1 "invalid JSON: refused"
eq "$(cat "$SETTINGS")" "{bad" "invalid JSON: the file is left alone"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '{"permissions":"bad"}' > "$SETTINGS"
run install; eq $? 1 "non-object permissions: refused"
eq "$(cat "$SETTINGS")" '{"permissions":"bad"}' "non-object permissions: left alone"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '{"permissions":{"allow":"bad"}}' > "$SETTINGS"
run install; eq $? 1 "non-array permissions.allow: refused"
eq "$(cat "$SETTINGS")" '{"permissions":{"allow":"bad"}}' "non-array permissions.allow: left alone"

reset; mkdir -p "$HOME/.gemini/antigravity-cli"; echo '{"permissions":{"ask":"bad"}}' > "$SETTINGS"
run install; eq $? 1 "non-array permissions.ask: refused"
eq "$(cat "$SETTINGS")" '{"permissions":{"ask":"bad"}}' "non-array permissions.ask: left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
