#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-settings.ts in a throwaway $HOME: what
# counts as set, that install keeps every other key, that $HERDR_APP_HOME picks
# the folder, that bad options are refused and a file that isn't a JSON
# object is left alone. Run: tests/test-herdr-settings.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/herdr/.loadout/herdr-settings.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
unset HERDR_APP_HOME
SETTINGS="$HOME/.config/herdr-app/settings.json"
OPTS='{"telemetry":false,"updates":"off","font":"FiraCode Nerd Font Mono","fontSize":12}'

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" "${2:-$OPTS}" > "$WORK/out" 2>&1 < /dev/null; }
key() { jq -c "$1" "$SETTINGS"; }
reset() { rm -rf "$HOME"; mkdir -p "$HOME"; }

reset
run check; eq $? 1 "no file: check says no"
run install; eq $? 0 "no file: install works"
eq "$(key '{telemetry,updates,font,font_size}')" '{"telemetry":false,"updates":"off","font":"FiraCode Nerd Font Mono","font_size":12}' "no file: install writes the keys, font_size by the app's name"
run check; eq $? 0 "after install: check says yes"

reset; mkdir -p "$HOME/.config/herdr-app"
echo '{"zoom":1,"sounds":{"enabled":true},"font":"Menlo","font_size":14,"telemetry":true}' > "$SETTINGS"
run check; eq $? 1 "other values: check says no"
grep -q "font isn't" "$WORK/out" && ok "check names what differs" || bad "check names what differs"
run install
eq "$(key '{font,font_size,telemetry,updates}')" '{"font":"FiraCode Nerd Font Mono","font_size":12,"telemetry":false,"updates":"off"}' "other values: replaced"
eq "$(key '{zoom,sounds}')" '{"zoom":1,"sounds":{"enabled":true}}' "the app's own keys are kept"

reset
run install '{"telemetry":false}'; eq "$(key .)" '{"telemetry":false}' "only the keys given are written"
run check '{"telemetry":false}'; eq $? 0 "and only those are checked"

reset; export HERDR_APP_HOME="$WORK/elsewhere"
run install '{"updates":"notify"}'
eq "$(jq -c .updates "$WORK/elsewhere/settings.json")" '"notify"' "\$HERDR_APP_HOME picks the folder"
eq "$([[ -e $SETTINGS ]] && echo yes || echo no)" "no" "and the default one is left alone"
unset HERDR_APP_HOME

reset
run install '{}'; eq $? 1 "no options: refused"
run install '{"updates":"sometimes"}'; eq $? 1 "a bad updates value: refused"
run install '{"fontSize":0}'; eq $? 1 "a bad font size: refused"
run install '{"colour":"red"}'; eq $? 1 "an unknown option: refused"
eq "$([[ -e $SETTINGS ]] && echo yes || echo no)" "no" "refused options write nothing"

reset; mkdir -p "$HOME/.config/herdr-app"; echo '[1,2]' > "$SETTINGS"
run install; eq $? 1 "not an object: refused"
eq "$(cat "$SETTINGS")" "[1,2]" "not an object: the file is left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
