#!/usr/bin/env bash
# Tests loadouts/herdr/.loadout/herdr-omarchy-theme.ts, each case in a new
# throwaway $HOME, with Omarchy's commands faked: what check says no to
# (other colors in Herdr, the mode's half on another theme, in the layout Herdr
# shows), and that install selects the theme. The folders stay in the system's temporary one, a few small files each.
# Run: tests/test-herdr-omarchy-theme.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULE="$REPO/loadouts/herdr/.loadout/herdr-omarchy-theme.ts"
WORK="$(mktemp -d)"
export LOADOUT_REPO="$REPO" PATH="$WORK/bin:$PATH"
unset HERDR_APP_HOME

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
said() { grep -q "$1" "$HOME/out" && ok "$2" || bad "$2 ($(cat "$HOME/out"))"; }
run() { loadout bun "$REPO/tests/run-module.ts" "$MODULE" "$1" > "$HOME/out" 2>&1 < /dev/null; }

mkdir -p "$WORK/bin"
cat > "$WORK/bin/omarchy-theme-color" <<'SH'
#!/bin/sh
echo dark
SH
cat > "$WORK/bin/omarchy-theme-set-herdr-app" <<'SH'
#!/bin/sh
echo "select $*" >> "$HOME/log"
cp "$HOME/.local/state/omarchy/current/theme/herdr-app.json" "$HOME/.config/herdr-app/themes/omarchy.json"
echo '{"theme":{"light":"paper","dark":"omarchy"}}' > "$HOME/.config/herdr-app/layouts/.state/main.json"
SH
chmod +x "$WORK"/bin/*

# A new home with everything in place: the theme's colors in Herdr, selected for dark.
home() {
  HOME="$(mktemp -d "$WORK/home.XXXXXX")"; export HOME
  RENDERED="$HOME/.local/state/omarchy/current/theme/herdr-app.json"
  THEME="$HOME/.config/herdr-app/themes/omarchy.json"
  STATE="$HOME/.config/herdr-app/layouts/.state/main.json"
  mkdir -p "${RENDERED%/*}" "${THEME%/*}" "${STATE%/*}"
  echo '{}' > "$HOME/.config/herdr-app/shared.json"
  echo '{"theme":{"light":"paper","dark":"graphite"}}' > "$HOME/.config/herdr-app/layouts/main.json"
  echo '{"a":1}' > "$RENDERED"
  echo '{"a":1}' > "$THEME"
  echo '{"theme":{"light":"paper","dark":"omarchy"}}' > "$STATE"
}

home
run check; eq $? 0 "all in place: check says yes"

home; echo '{"a":2}' > "$THEME"
run check; eq $? 1 "other colors in Herdr: check says no"
run install; eq $? 0 "install works"
eq "$(cat "$HOME/log")" "select --activate" "it selects the theme"
run check; eq $? 0 "after install: check says yes"

home; echo '{"theme":{"light":"omarchy","dark":"graphite"}}' > "$STATE"
run check; eq $? 1 "the mode's half on another theme: check says no"
said "dark theme isn't Omarchy" "and it names the mode"

home; echo '{}' > "$STATE"
run check; eq $? 1 "no theme picked: check says no"

echo '{"theme":{"light":"omarchy","dark":"omarchy"}}' > "$HOME/.config/herdr-app/layouts/main.json"
run check; eq $? 0 "none picked, and the layout's own is Omarchy: check says yes"

home; echo '{"theme":"omarchy"}' > "$STATE"
run check; eq $? 0 "one theme for both modes: check says yes"

home; echo '{"layout":"marked"}' > "$HOME/.config/herdr-app/shared.json"
echo '{"theme":"graphite"}' > "${STATE%/*}/marked.json"
run check; eq $? 1 "another theme in the layout Herdr shows: check says no"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
