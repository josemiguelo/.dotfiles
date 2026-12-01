#!/usr/bin/env bash
# Tests loadouts/workmux/home/private_dot_local/bin/executable_workmux-dashboard:
# the backend it pins. `workmux` is a fake in the fixture $HOME's ~/.local/bin,
# which the script puts first on PATH, and logs the backend it was given.
# Run: tests/test-workmux-dashboard.sh
set -u

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/loadouts/workmux/home/private_dot_local/bin/executable_workmux-dashboard"
WORK="$(mktemp -d)"
trap 'rm -rf -- "${WORK:?}"' EXIT

mkdir -p "$WORK/.local/bin" "$WORK/.local/lib"
echo "BREW_PREFIX=$WORK/brew" > "$WORK/.local/lib/brew-prefix.sh"
LOG="$WORK/workmux.log"
cat > "$WORK/.local/bin/workmux" <<EOF
#!/bin/sh
echo "\$WORKMUX_BACKEND \$*" >> "$LOG"
EOF
chmod +x "$WORK/.local/bin/workmux"

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }

# run TMUX_VALUE REX_BLOCK_VALUE INHERITED_BACKEND: what the fake workmux got.
run() {
  : > "$LOG"
  HOME="$WORK" TMUX="$1" REX_BLOCK="$2" WORKMUX_BACKEND="$3" bash "$SCRIPT" >/dev/null 2>&1
  cat "$LOG"
}

eq "$(run "" "" "")" "tmux dashboard" "kitty's overlay: tmux"
eq "$(run "fake" "" "")" "tmux dashboard" "a tmux popup: tmux"
eq "$(run "" "block:1" "")" "rex dashboard" "a Rex terminal: rex"
eq "$(run "fake" "block:1" "rex")" "tmux dashboard" "tmux inside a Rex terminal: tmux"
eq "$(run "" "" "rex")" "tmux dashboard" "an inherited rex outside Rex: tmux"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
