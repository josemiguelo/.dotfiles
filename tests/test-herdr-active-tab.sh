#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-active-tab.ts, each case in a new
# throwaway $HOME with a small stand-in for Herdr's files and a fake herdr-app:
# the copies install makes, that a Herdr update makes check say no, and that
# changed code is an error that writes nothing. The folders stay in the
# system's temporary one, a few small files each.
# Run: tests/test-herdr-active-tab.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/herdr/.loadout/herdr-active-tab.ts"
WORK="$(mktemp -d)"
export LOADOUT_REPO="$REPO" PATH="$WORK/bin:$PATH"
unset HERDR_APP_HOME

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
has() { grep -qF -- "$2" "$1" && ok "$3" || bad "$3 ($(cat "$1"))"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" > "$HOME/out" 2>&1 < /dev/null; }

mkdir -p "$WORK/bin"
cat > "$WORK/bin/herdr-app" <<'SH'
#!/bin/sh
echo "$*" >> "$HOME/log"
app="$HOME/.config/herdr-app"
case "$2" in
  layout.clone) cp "$app/layouts/main.json" "$app/layouts/marked.json" ;;
  layout.switch) echo '{"layout":"marked"}' > "$app/shared.json" ;;
esac
SH
chmod +x "$WORK/bin/herdr-app"

home() {
  HOME="$(mktemp -d "$WORK/home.XXXXXX")"; export HOME
  APP="$HOME/.config/herdr-app"
  mkdir -p "$APP/mods/sheet-tabs" "$APP/layouts"
  echo '{}' > "$APP/shared.json"
  echo '{ "content": { "mod": "sheet-tabs" } }' > "$APP/layouts/main.json"
  echo '{ "place": "none" }' > "$APP/mods/sheet-tabs/mod.json"
  for f in foot-left.svg foot-right.svg preview.svg sidebar.js; do echo "$f" > "$APP/mods/sheet-tabs/$f"; done
  cat > "$APP/mods/sheet-tabs/main.js" <<'JS'
const foot = side => svg(`mods/sheet-tabs/foot-${side}.svg`);
openOverlay({ mod: "sheet-tabs" });
        .text_color(ink)
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = c.id; });
        .when(c.active && !compact, el => el.child(foot("right").right(0)));
JS
}
MAIN=mods/marked-tabs/main.js

home
run check; eq $? 1 "nothing made yet: check says no"
run install; eq $? 0 "install works"
eq "$(cat "$HOME/log")" "$(printf 'do layout.clone --name main --as marked\ndo layout.switch --name marked')" "it clones Herdr's layout and shows it"
has "$APP/layouts/marked.json" '"mod": "marked-tabs"' "the layout has the copied tab bar"
has "$APP/$MAIN" 'border_color(t.accent)' "the tab has the border"
has "$APP/$MAIN" 'mods/marked-tabs/line-${side}.svg' "and its curves"
grep -q sheet-tabs "$APP/$MAIN" && bad "the copy names the original" || ok "the copy uses its own files"
run check; eq $? 0 "after install: check says yes"

echo '// new' >> "$APP/mods/sheet-tabs/main.js"
run check; eq $? 1 "Herdr updated its tab bar: check says no"
run install; has "$APP/$MAIN" '// new' "install brings the update"
eq "$(grep -c clone "$HOME/log")" 1 "without cloning the layout again"
run check; eq $? 0 "and check says yes"

echo '{"layout":"main"}' > "$APP/shared.json"
run check; eq $? 1 "another layout shown: check says no"

home; echo 'rewritten' > "$APP/mods/sheet-tabs/main.js"
run install; eq $? 1 "the tab bar's code changed: install fails"
has "$HOME/out" "fix EDITS" "and says what to fix"
[[ -e "$APP/mods/marked-tabs" || -e "$HOME/log" ]] && bad "it wrote something" || ok "and writes nothing"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
