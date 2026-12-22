#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-keys.ts in a throwaway $HOME: what counts
# as set, that install keeps every other chord and section, that it refuses to
# make the file, that bad options are refused and a file that isn't a JSON
# object is left alone. Run: tests/test-herdr-keys.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/herdr/.loadout/herdr-keys.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
unset HERDR_APP_HOME
KEYS="$HOME/.config/herdr-app/keys.json"
OPTS='{"global":{"cmd-shift-s":"mod.open:scratch"}}'

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" "${2:-$OPTS}" > "$WORK/out" 2>&1 < /dev/null; }
key() { jq -c "$1" "$KEYS"; }
reset() { rm -rf "$HOME"; mkdir -p "$HOME/.config/herdr-app"; }
DEFAULTS='{"global":{"cmd-q":"app.quit","cmd-p":"mod.open:picker"},"terminal":{"ctrl-shift-c":"terminal.copy"}}'

reset; echo "$DEFAULTS" > "$KEYS"
run check; eq $? 1 "chord missing: check says no"
grep -q "cmd-shift-s isn't" "$WORK/out" && ok "check names the chord" || bad "check names the chord"
run install; eq $? 0 "chord missing: install works"
eq "$(key '.global["cmd-shift-s"]')" '"mod.open:scratch"' "the chord is written"
eq "$(key '{q: .global["cmd-q"], p: .global["cmd-p"], t: .terminal}')" '{"q":"app.quit","p":"mod.open:picker","t":{"ctrl-shift-c":"terminal.copy"}}' "every other chord and section is kept"
run check; eq $? 0 "after install: check says yes"

reset; echo '{"global":{"cmd-shift-s":"app.quit"},"terminal":{}}' > "$KEYS"
run install; eq "$(key '.global["cmd-shift-s"]')" '"mod.open:scratch"' "another command on the chord: replaced"

reset; echo '{"terminal":{"a":"b"}}' > "$KEYS"
run install; eq "$(key '.global')" '{"cmd-shift-s":"mod.open:scratch"}' "no global section: made"

reset
run install; eq $? 1 "no keys.json: refused"
grep -q "start Herdr once" "$WORK/out" && ok "and it says to start Herdr" || bad "and it says to start Herdr"
eq "$([[ -e $KEYS ]] && echo yes || echo no)" "no" "and it makes no file"

reset; export HERDR_APP_HOME="$WORK/elsewhere"; mkdir -p "$HERDR_APP_HOME"; echo "$DEFAULTS" > "$HERDR_APP_HOME/keys.json"
run install; eq "$(jq -c '.global["cmd-shift-s"]' "$HERDR_APP_HOME/keys.json")" '"mod.open:scratch"' "\$HERDR_APP_HOME picks the folder"
unset HERDR_APP_HOME

reset; echo "$DEFAULTS" > "$KEYS"
run install '{}'; eq $? 1 "no global: refused"
run install '{"global":{}}'; eq $? 1 "no chords: refused"
run install '{"global":{"cmd-x":""}}'; eq $? 1 "an empty command: refused"
run install '{"global":{"cmd-x":"a"},"terminal":{}}'; eq $? 1 "an unknown option: refused"
eq "$(key .)" "$(echo "$DEFAULTS" | jq -c .)" "refused options write nothing"

reset; echo '[1,2]' > "$KEYS"
run install; eq $? 1 "not an object: refused"
eq "$(cat "$KEYS")" "[1,2]" "not an object: the file is left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
