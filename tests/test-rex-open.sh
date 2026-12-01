#!/usr/bin/env bash
# Tests loadouts/rex/home/private_dot_local/bin/executable_rex-open: what it
# lists, the session it makes for a directory (with and without a tmuxinator
# layout) and how it opens a worktree. git, jq and yq are the real ones; `rex`,
# `workmux` and `zoxide` are fakes in a throwaway $HOME that log their
# arguments. Run: tests/test-rex-open.sh
set -u

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/loadouts/rex/home/private_dot_local/bin/executable_rex-open"
# pwd -P: git reports the real path, and on macOS /var is a link to /private/var.
WORK="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf -- "${WORK:?}"' EXIT
H="$WORK/home"
LOG="$WORK/log"
mkdir -p "$H/.local/bin" "$H/.local/lib" "$H/.config/tmuxinator"
echo "BREW_PREFIX=$WORK/brew" > "$H/.local/lib/brew-prefix.sh"

# rex: $WORK/sessions holds the open sessions' JSON; `new` prints a new id.
cat > "$H/.local/bin/rex" <<EOF
#!/usr/bin/env bash
printf 'rex' >> "$LOG"; printf ' [%s]' "\$@" >> "$LOG"; echo >> "$LOG"
case "\$1 \$2" in
"ls --json") echo "{\"sessions\":[\$(cat "$WORK/sessions" 2>/dev/null)]}" ;;
"new "*) echo '{"session_id":"session:new"}' ;;
"do session.select") [[ ! -e "$WORK/no-remote" ]] ;;
esac
EOF
cat > "$H/.local/bin/workmux" <<EOF
#!/usr/bin/env bash
echo "workmux backend=\$WORKMUX_BACKEND cwd=\$PWD \$*" >> "$LOG"
EOF
cat > "$H/.local/bin/zoxide" <<EOF
#!/bin/sh
cat "$WORK/zoxide" 2>/dev/null
EOF
chmod +x "$H/.local/bin/"*

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1"; }
bad() { fail=$((fail + 1)); echo "  FAIL - $1"; }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])"; }
contains() { [[ "$1" == *"$2"* ]] && ok "$3" || bad "$3 (expected to contain [$2], got [$1])"; }
lacks() { [[ "$1" != *"$2"* ]] && ok "$3" || bad "$3 (expected not to contain [$2], got [$1])"; }

reset() { rm -f "$WORK"/{log,sessions,no-remote,zoxide} "$H/.config/tmuxinator/"*; : > "$LOG"; }
run() { HOME="$H" SHELL=/bin/zsh /bin/bash "$SCRIPT" "$@" < /dev/null 2> "$WORK/err"; }
log() { cat "$LOG"; }
T=$'\t'

# A bare repo with two worktrees in a sibling folder, like workmux's.
git init --bare -q "$WORK/proj"
seed="$WORK/seed"
git init -q -b main "$seed"
git -C "$seed" -c user.email=t@t -c user.name=t commit -q --allow-empty -m seed
git -C "$seed" push -q "$WORK/proj" HEAD:main
git -C "$WORK/proj" worktree add -q -b feat-cfg "$WORK/proj__worktrees/feat-cfg" main
git -C "$WORK/proj" worktree add -q -b feat-plain "$WORK/proj__worktrees/feat-plain" main
: > "$WORK/proj__worktrees/feat-cfg/.workmux.yaml"
CFG_WT="$WORK/proj__worktrees/feat-cfg"
PLAIN_WT="$WORK/proj__worktrees/feat-plain"

echo "list"
reset
printf ' 9.0 %s\n 1.0 %s\n' "$WORK/my dir.x" "$WORK/rare" > "$WORK/zoxide"
out="$(run list "$CFG_WT")"
contains "$out" "worktree$T$CFG_WT${T}proj feat-cfg$T$CFG_WT" "a worktree, labelled as workmux's session"
contains "$out" "dir$T$WORK/my dir.x${T}my_dir_x$T$WORK/my dir.x" "a zoxide directory, with a space in it"
lacks "$out" "$WORK/rare" "one below the score is left out"
lacks "$out" "$T$WORK/proj$T" "the bare repo isn't listed"
eq "$(log)" "" "list never calls rex (the server's PATH has none)"
contains "$(run list "$WORK/proj__worktrees")" "proj feat-plain" "from the worktrees folder: still lists them"
eq "$(run list "$WORK" | grep -c '^worktree')" "0" "outside a repo: no worktrees"

echo "dir"
mkdir -p "$WORK/plain" "$WORK/named" "$WORK/own" "$WORK/elsewhere"

reset
run dir "$WORK/plain"
contains "$(log)" "rex [new] [plain] [-c] [$WORK/plain] [--json]" "a new session in the directory"
contains "$(log)" "rex [do] [session.select] [session_id=session:new]" "and shows it"

reset; echo '{"session_id":"session:old","label":"plain"}' > "$WORK/sessions"
run dir "$WORK/plain"
lacks "$(log)" "[new]" "an open session of that name: no second one"
contains "$(log)" "[session_id=session:old]" "shows it"

reset; touch "$WORK/no-remote"
run dir "$WORK/plain"; eq "$?" "1" "switching refused: fails, so the message stays"
[[ "$OSTYPE" == darwin* ]] && key=cmd+k || key=ctrl+k
contains "$(cat "$WORK/err")" "switch to it with $key" "switching refused: says how to switch, with this OS's key"

reset
cat > "$H/.config/tmuxinator/named.yml" <<EOF
name: named
root: ~/layout-root

windows:
  - repo: nvim
  - shell:
  - other:
      root: $WORK/elsewhere
EOF
run dir "$WORK/named"
contains "$(log)" "rex [new] [named] [--window] [repo] [-c] [$H/layout-root] [--interactive] [--json] [--] [zsh] [-c] [nvim; exec /bin/zsh]" \
  "a layout: the first window makes the session, at the layout's root, ~ expanded"
contains "$(log)" "rex [window] [new] [-s] [session:new] [shell] [-c] [$H/layout-root] [--focus=false]" \
  "a window with no command: a shell"
lacks "$(log | grep '\[shell\]')" "[--]" "and runs nothing"
contains "$(log)" "rex [window] [new] [-s] [session:new] [other] [-c] [$WORK/elsewhere] [--focus=false]" \
  "a window's own root"

reset
printf 'name: x\nwindows:\n  - mine: ls -la\n' > "$WORK/own/.tmuxinator.yml"
printf 'name: own\nwindows:\n  - theirs: pwd\n' > "$H/.config/tmuxinator/own.yml"
run dir "$WORK/own"
contains "$(log)" "[--window] [mine] [-c] [$WORK/own]" "the directory's own .tmuxinator.yml wins; no root means the directory"
contains "$(log)" "[ls -la; exec /bin/zsh]" "its command, as written"

echo "worktree"
reset; run worktree "$CFG_WT"
eq "$(log)" "workmux backend=rex cwd=$CFG_WT open -s --config $CFG_WT/.workmux.yaml feat-cfg" \
  "workmux opens it in Rex, with the worktree's own .workmux.yaml"
reset; run worktree "$PLAIN_WT"
eq "$(log)" "workmux backend=rex cwd=$PLAIN_WT open -s feat-plain" "without one: no --config"

echo "usage"
reset; run nonsense; eq "$?" "2" "an unknown subcommand: usage"

echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
