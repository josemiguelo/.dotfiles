#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-settings.ts in a throwaway $HOME: what
# counts as set, leaf-by-leaf merging for nested sounds and layouts objects,
# that install keeps every unmanaged key, that $HERDR_APP_HOME picks the
# folder, that bad options are refused and malformed JSON objects are left
# alone. Run: tests/test-herdr-settings.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/herdr/.loadout/herdr-settings.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT
export HOME="$WORK/home" LOADOUT_REPO="$REPO"
unset HERDR_APP_HOME
SETTINGS="$HOME/.config/herdr-app/settings.json"
OPTS='{"telemetry":false,"updates":"off","font":"FiraCode Nerd Font Mono","fontSize":12}'
FULL_OPTS='{"telemetry":false,"font":"FiraCode Nerd Font Mono","uiFont":"FiraCode Nerd Font","fontSize":14,"fontLigatures":true,"zoom":0.9,"sounds":{"enabled":true},"terminalRtl":false,"terminalLineHeight":1,"terminalCellWidth":1,"terminalScrollSpeed":1,"minimumContrast":1,"followDesktopWallpaper":false,"layouts":{"omarchy":{"spacing":"compact","bars":"compact","text_padding":"compact","borders":"thick","corners":"square","pane_titles":"always","tab_bar":true,"sidebar_footer":false,"auto_pin_sessions":true}}}'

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
run install "$FULL_OPTS"; eq $? 0 "full options: install works"
run check "$FULL_OPTS"; eq $? 0 "full options: check passes"
eq "$(key '{ui_font,font_size,font_ligatures,zoom,terminal_rtl,terminal_line_height,terminal_cell_width,terminal_scroll_speed,minimum_contrast,follow_desktop_wallpaper}')" '{"ui_font":"FiraCode Nerd Font","font_size":14,"font_ligatures":true,"zoom":0.9,"terminal_rtl":false,"terminal_line_height":1,"terminal_cell_width":1,"terminal_scroll_speed":1,"minimum_contrast":1,"follow_desktop_wallpaper":false}' "all snake_case top-level keys written"
eq "$(key '.layouts.omarchy | {spacing,borders,sidebar_footer,auto_pin_sessions}')" '{"spacing":"compact","borders":"thick","sidebar_footer":false,"auto_pin_sessions":true}' "nested layouts.omarchy keys written"

reset; mkdir -p "$HOME/.config/herdr-app"
echo '{"zoom":0.8999999761581421}' > "$SETTINGS"
run check '{"zoom":0.9}'; eq $? 0 "f32 zoom rounding from Herdr satisfies check"

reset; mkdir -p "$HOME/.config/herdr-app"
echo '{"sounds":{"enabled":false,"done":"custom.mp3"},"layouts":{"main":{"pane_gaps":4},"omarchy":{"spacing":"normal","top_bar":false}}}' > "$SETTINGS"
run check "$FULL_OPTS"; eq $? 1 "nested drift: check says no"
grep -q "sounds.enabled isn't true" "$WORK/out" && ok "check reports dotted sounds path" || bad "check reports dotted sounds path"
grep -q 'layouts.omarchy.spacing isn'\''t "compact"' "$WORK/out" && ok "check reports dotted layout option path" || bad "check reports dotted layout option path"
run install "$FULL_OPTS"; eq $? 0 "nested merge: install works"
run check "$FULL_OPTS"; eq $? 0 "nested merge: check passes"
eq "$(key '.sounds')" '{"enabled":true,"done":"custom.mp3"}' "sounds merges leaf-by-leaf, keeping custom done sound"
eq "$(key '.layouts.main')" '{"pane_gaps":4}' "other layouts are preserved"
eq "$(key '.layouts.omarchy.top_bar')" 'false' "unmanaged keys inside layouts.omarchy are preserved"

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
run install '{"uiFont":""}'; eq $? 1 "an empty uiFont: refused"
run install '{"zoom":4}'; eq $? 1 "zoom above range: refused"
run install '{"terminalLineHeight":0.5}'; eq $? 1 "line height below range: refused"
run install '{"terminalCellWidth":2.5}'; eq $? 1 "cell width above range: refused"
run install '{"terminalScrollSpeed":0}'; eq $? 1 "scroll speed below range: refused"
run install '{"minimumContrast":25}'; eq $? 1 "minimum contrast above range: refused"
run install '{"sounds":{}}'; eq $? 1 "empty sounds object: refused"
run install '{"sounds":{"volume":1}}'; eq $? 1 "unknown sounds key: refused"
run install '{"layouts":{}}'; eq $? 1 "empty layouts object: refused"
run install '{"layouts":{"omarchy":{}}}'; eq $? 1 "empty layout options object: refused"
run install '{"layouts":{"omarchy":{"spacing":["compact"]}}}'; eq $? 1 "non-primitive layout value: refused"
run install '{"colour":"red"}'; eq $? 1 "an unknown option: refused"
eq "$([[ -e $SETTINGS ]] && echo yes || echo no)" "no" "refused options write nothing"

reset; mkdir -p "$HOME/.config/herdr-app"; echo '[1,2]' > "$SETTINGS"
run install; eq $? 1 "not an object: refused"
eq "$(cat "$SETTINGS")" "[1,2]" "not an object: the file is left alone"

reset; mkdir -p "$HOME/.config/herdr-app"; echo '{"layouts":"bad"}' > "$SETTINGS"
run install '{"layouts":{"omarchy":{"spacing":"compact"}}}'; eq $? 1 "non-object nested container: refused"
eq "$(cat "$SETTINGS")" '{"layouts":"bad"}' "non-object nested container: the file is left alone"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
