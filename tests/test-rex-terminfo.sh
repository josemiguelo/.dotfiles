#!/usr/bin/env bash
# Tests loadouts/rex/.loadout/terminfo.ts with a fake rex in a throwaway $HOME:
# where it's found, what counts as set up, and the setup. REX_APPLICATIONS
# stands in for /Applications. Run: tests/test-rex-terminfo.sh
set -u

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$REPO/loadouts/rex/.loadout/terminfo.ts"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT

SERVER="$WORK/home/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS"
BUNDLE="$WORK/apps/Rex Beta.app/Contents/Helpers/Rex Server.rex/Contents/MacOS"
# State in $WORK: ready (set up), stale (guard out of date), stuck (setup fixes nothing).
cat > "$WORK/rex" <<F
#!/usr/bin/env bash
W="$WORK"
echo "\$*" >> "\$W/log"
case "\$*" in
*"terminfo status --json")
  guard=missing conclusion="Not ready: the entry is not installed."
  [[ ! -e \$W/ready ]] || { guard=current conclusion="Ready: a terminal gets TERM=xterm-rex."; }
  [[ ! -e \$W/stale ]] || guard="out of date"
  echo "{\"guard_file_state\":\"\$guard\",\"conclusion\":\"\$conclusion\"}" ;;
*"terminfo setup") [[ -e \$W/stuck ]] || { touch "\$W/ready"; rm -f "\$W/stale"; } ;;
esac
F
chmod +x "$WORK/rex"
export LOADOUT_REPO="$REPO"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
# reset DIR...: a clean state, with rex installed in each DIR.
reset() {
  rm -rf "$WORK"/{home,apps,ready,stale,stuck,log}
  mkdir -p "$WORK/home" "$WORK/apps"
  local dir
  for dir in "$@"; do mkdir -p "$dir" && cp "$WORK/rex" "$dir/rex"; done
  touch "$WORK/log"
}
setups() { grep -c 'terminfo setup' "$WORK/log"; }
run() {
  HOME="$WORK/home" REX_APPLICATIONS="$WORK/apps" \
    loadout bun "$REPO/tests/run-module.ts" "$SCRIPT" "$@" > "$WORK/out" 2>&1 < /dev/null
}

reset; run check; eq $? 1 "no Rex: check says no"
run install; eq "$(( $? != 0 ))" 1 "no Rex: install fails"
grep -q 'Install Rex first' "$WORK/out" && ok "no Rex: says to install it" || bad "no Rex: says to install it ($(cat "$WORK/out"))"

reset "$SERVER"; run check; eq $? 1 "not set up: check says no"
run install; eq "$? $(setups)" "0 1" "not set up: install runs the setup"
run check; eq $? 0 "set up: check says yes"
run install; eq "$? $(setups)" "0 2" "set up: running the setup again is harmless"

reset "$SERVER"; touch "$WORK/ready" "$WORK/stale"; run check; eq $? 1 "guard out of date: check says no"
run install; eq "$? $(setups)" "0 1" "guard out of date: the setup refreshes it"

reset "$SERVER"; touch "$WORK/stuck"; run install; eq "$(( $? != 0 )) $(setups)" "1 1" "a setup that fixes nothing: an error"

reset "$BUNDLE"; run install; eq "$? $(setups)" "0 1" "app never opened: the bundle's rex does it"

grep -qv -- '--autostart=false' "$WORK/log" && bad "never starts a server" || ok "never starts a server"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
