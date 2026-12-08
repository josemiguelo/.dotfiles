#!/usr/bin/env zsh
# Tests loadouts/zsh/home/private_dot_config/zsh/functions/start-home-session,
# through its two launchers, start-dotfiles-change (loadout-hq, LOADOUT_HQ_*)
# and start-t2-change (omarchy-t2-hq, T2_HQ_*), separate homes sharing only it:
# which multiplexer it opens the session in, in loadout-hq, with what it tells
# claude, the conversation it starts or resumes, the names it refuses, the
# name it asks for on a terminal, and a prompt for a session already open.
# `tmux`, `rex`, `pgrep` and the tmux scripts are fakes that log their
# arguments, in a throwaway $HOME, so no real session is touched; jq and git
# are the real ones, with a throwaway origin and bare clone of loadout-hq, so
# the session's worktree, its branch and the fetch before it are real. Run: tests/test-start-home-session.zsh

SCRIPT_DIR="${0:A:h}/.."
FUNCTIONS="$SCRIPT_DIR/loadouts/zsh/home/private_dot_config/zsh/functions"
WORK="${$(mktemp -d):A}"
cleanup() { rm -rf -- "${WORK:?}" }
trap cleanup EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); echo "  ok - $1" }
bad() { fail=$((fail + 1)); echo "  FAIL - $1" }
eq() { [[ "$1" == "$2" ]] && ok "$3" || bad "$3 (expected [$2], got [$1])" }
contains() { [[ "$1" == *"$2"* ]] && ok "$3" || bad "$3 (expected to contain [$2], got [$1])" }
lacks() { [[ "$1" != *"$2"* ]] && ok "$3" || bad "$3 (expected not to contain [$2], got [$1])" }

H="$WORK/home"
BIN="$WORK/bin"
BARE="$H/Repos/gh/josemiguelo/loadout-hq"
HQ="$BARE/all_worktrees/my-change"
STATE="$H/.local/state/loadout-hq"
ORIGIN="$WORK/origin"
mkdir -p "$H/.local/bin" "$BIN"
g() { git -c user.name=t -c user.email=t@t -c init.defaultBranch=main "$@" }
# loadout-hq's origin, and its bare clone as bare-repos makes it.
g init -q "$ORIGIN"; print agents > "$ORIGIN/AGENTS.md"
g -C "$ORIGIN" add -A; g -C "$ORIGIN" commit -qm one
g clone -q --bare "$ORIGIN" "$BARE"
g -C "$BARE" config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
g -C "$BARE" worktree add -q "$BARE/all_worktrees/main" main
# A commit origin has and the clone hasn't fetched: a new worktree starts there.
print more >> "$ORIGIN/AGENTS.md"; g -C "$ORIGIN" commit -qam two
for name in tmux-ensure-server tmux-goto; do
  print -r -- "#!/bin/sh
echo \"$name \$*\" >> $WORK/log" > "$H/.local/bin/$name"
  chmod +x "$H/.local/bin/$name"
done

# tmux: has-session succeeds when $WORK/tmux-session exists, and the session
# runs in the folder $WORK/tmux-session holds.
cat > "$BIN/tmux" <<EOF
#!/bin/sh
echo "tmux \$*" >> $WORK/log
[ "\$1" = has-session ] && { [ -e $WORK/tmux-session ]; exit; }
[ "\$1" = display-message ] && { cat $WORK/tmux-session; exit; }
exit 0
EOF
# rex: $WORK/open holds the open session's id, $WORK/labels the JSON labels.
# `send` appends its last argument, byte for byte, to $WORK/sent. As in a Rex
# terminal, a block of another session is only found with -s: `block call` and
# `send` fail without it.
cat > "$BIN/rex" <<EOF
#!/usr/bin/env zsh
print -r -- "rex \$*" >> $WORK/log
case "\$1 \$2" in
"api call") [[ -e $WORK/open && \$4 == \$(<$WORK/open) ]] || exit 3
  print '{"windows":[{"label":"agent","focused_block_id":"block:7"}]}' ;;
"ls --json") print -r -- "{\"sessions\":[\$(cat $WORK/labels 2>/dev/null)]}" ;;
"new "*) print '{"session_id":"session:new"}' ;;
"block call") [[ \$3 == -s ]] || exit 1; print '{"child":{"pid":4321}}' ;;
"send -s") print -rn -- "\${@[-1]}" >> $WORK/sent ;;
"do session.select") [[ ! -e $WORK/no-remote ]] ;;
esac
EOF
# pgrep: claude runs under the agent window's process when $WORK/claude exists.
cat > "$BIN/pgrep" <<EOF
#!/bin/sh
[ -e $WORK/claude ]
EOF
chmod +x "$BIN"/*

reset() {
  rm -rf -- "$WORK"/{log,sent,open,labels,claude,no-remote,tmux-session} "$STATE"
  [[ -d "$WORK/origin-away" ]] && mv "$WORK/origin-away" "$ORIGIN"
  local wt
  for wt in "$BARE"/all_worktrees/*(N); do
    [[ ${wt:t} == main ]] || g -C "$BARE" worktree remove --force "$wt"
  done
  g -C "$BARE" for-each-ref --format='%(refname:short)' refs/heads | grep -vx main | while read b; do g -C "$BARE" branch -qD "$b"; done
  : > "$WORK/log"
}
# run TMUX REX_BLOCK ARGS...: the function in a fresh zsh.
run() {
  local tmux_val="$1" rex_val="$2"; shift 2
  HOME="$H" PATH="$H/.local/bin:$BIN:$PATH" TMUX="$tmux_val" REX_BLOCK="$rex_val" \
    SHELL=/bin/zsh FUNCTIONS="$FUNCTIONS" zsh -f -c '
      fpath=($FUNCTIONS $fpath)
      autoload -Uz start-dotfiles-change
      start-dotfiles-change "$@"
    ' _ "$@" > "$WORK/out" 2>&1
}
# run_tty INPUT ARGS...: the same in an interactive zsh on a pseudo-terminal
# (script(1), whose arguments differ on macOS), INPUT typed into it.
run_tty() {
  local input="$1"; shift
  local cmd="fpath=($FUNCTIONS \$fpath); autoload -Uz start-dotfiles-change; start-dotfiles-change ${(j: :)${(q)@}}"
  local -a tty
  if [[ $OSTYPE == darwin* ]]; then tty=(script -q /dev/null zsh -f -i -c "$cmd")
  else tty=(script -qec "zsh -f -i -c ${(q)cmd}" /dev/null); fi
  print -rn -- "$input" | HOME="$H" PATH="$H/.local/bin:$BIN:$PATH" TMUX= REX_BLOCK= SHELL=/bin/zsh \
    "${tty[@]}" > "$WORK/out" 2>&1
}
log() { cat "$WORK/log" }
sent() { cat "$WORK/sent" 2>/dev/null }

### names ###
echo "names"
reset
run "" "" ; eq "$?" "1" "no name, no terminal: refused"
contains "$(cat "$WORK/out")" "usage:" "no name, no terminal: says the usage"
for bad_name in "a.b" "a:b" "a/b" "a b"; do
  reset
  run "" "" "$bad_name"
  contains "$(cat "$WORK/out")" "can't hold" "'$bad_name': refused"
  eq "$(log)" "" "'$bad_name': nothing opened"
done
echo "no name, on a terminal: it asks"
reset
run_tty $'asked-name\n'
contains "$(cat "$WORK/out")" "Session name: " "asks for the name"
contains "$(log)" "tmux new-session -d -s asked-name " "opens the session it's given"
reset
run_tty $'\n'
eq "$?" "0" "an empty answer: not a failure"
lacks "$(log)" "new-session" "an empty answer: nothing opened"
reset
run_tty $'half\x03'
lacks "$(log)" "new-session" "Ctrl-C: nothing opened"
reset
run_tty $'a.b\n'
contains "$(cat "$WORK/out")" "can't hold" "an answer it refuses: says why"
lacks "$(log)" "new-session" "an answer it refuses: nothing opened"

reset
run "" "" 'x~y'
contains "$(cat "$WORK/out")" "not a name git takes" "'x~y': refused, git takes no such branch"
reset
run "" "" main
contains "$(cat "$WORK/out")" "default branch, never a session's" "'main': refused, it's loadout-hq's default branch"
eq "$(log)" "" "'main': nothing opened"
reset; mv "$BARE" "$WORK/bare-away"
run "" "" my-change
contains "$(cat "$WORK/out")" "clone it first" "no loadout-hq: says to clone it"
mv "$WORK/bare-away" "$BARE"

### the session's worktree ###
echo "the session's worktree"
reset
run "" "" my-change
eq "$(git -C "$HQ" branch --show-current)" "my-change" "a new session: its own worktree, on a branch of its name"
eq "$(git -C "$HQ" rev-parse HEAD)" "$(git -C "$ORIGIN" rev-parse HEAD)" "a new session: from origin/main, fetched first"
git -C "$HQ" rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1 && bad "a new session: its branch tracks nothing" || ok "a new session: its branch tracks nothing"
eq "$(git -C "$BARE/all_worktrees/main" rev-parse HEAD)" "$(git -C "$BARE" rev-parse main)" "main's worktree is left as it was"

reset; run "" "" my-change; : > "$WORK/log"; mv "$ORIGIN" "$WORK/origin-away"
run "" "" my-change
contains "$(log)" "tmux new-session -d -s my-change " "its worktree is there: no fetch needed, offline is fine"

reset; run "" "" my-change
print mine >> "$HQ/AGENTS.md"; g -C "$HQ" commit -qam mine; mine=$(git -C "$HQ" rev-parse HEAD)
g -C "$BARE" worktree remove "$HQ"; : > "$WORK/log"
run "" "" my-change
eq "$(git -C "$HQ" rev-parse HEAD)" "$mine" "only its branch is left: put back on it, its commits kept"

reset; run "" "" my-change; rm -rf "$HQ"; : > "$WORK/log"
run "" "" my-change
eq "$(git -C "$HQ" branch --show-current)" "my-change" "its folder deleted by hand: forgotten, then put back on its branch"
contains "$(log)" "tmux new-session -d -s my-change " "its folder deleted by hand: the session opens"

reset; mv "$ORIGIN" "$WORK/origin-away"
run "" "" my-change
eq "$?" "1" "a new session, origin unreachable: refused"
contains "$(cat "$WORK/out")" "can't fetch" "a new session, origin unreachable: says so"
lacks "$(log)" "new-session" "a new session, origin unreachable: nothing opened"
[[ ! -e "$HQ" ]] && ok "a new session, origin unreachable: no worktree" || bad "a new session, origin unreachable: no worktree"

### tmux ###
echo "tmux: outside tmux and Rex, inside tmux, and tmux inside Rex"
for case in ":" "fake:" "fake:block:1"; do
  reset
  run "${case%%:*}" "${case#*:}" my-change
  contains "$(log)" "tmux new-session -d -s my-change -n agent -c $HQ LOADOUT_HQ_SESSION=my-change LOADOUT_HQ_MUX=tmux claude --name my-change; exec /bin/zsh" "[$case] opens a tmux session in loadout-hq, telling claude, a new conversation named my-change"
  lacks "$(log)" "rex " "[$case] never calls rex"
  [[ $(log) != *T2_HQ_* ]] && ok "[$case] none of another home's variables" || bad "[$case] none of another home's variables"
  contains "$(log)" "tmux-goto =my-change" "[$case] goes to it"
done

reset; print -r -- "$HQ" > "$WORK/tmux-session"
run "" "" my-change
lacks "$(log)" "new-session" "open in loadout-hq: no second session"
contains "$(log)" "tmux-goto =my-change" "open in loadout-hq: goes to it"

reset; print -r -- /elsewhere > "$WORK/tmux-session"
run "" "" my-change
eq "$?" "1" "the name is another session's: refused"
contains "$(cat "$WORK/out")" "pick another name" "the name is another session's: says so"
lacks "$(log)" "tmux-goto" "the name is another session's: doesn't go there"

reset
run "" "" -p $'first line\nsecond' my-change
contains "$(log)" "LOADOUT_HQ_MUX=tmux claude --name my-change \"\$(cat $STATE/my-change.prompt)\"; exec /bin/zsh" "a prompt: claude reads it from the state file"
eq "$(cat "$STATE/my-change.prompt")" $'first line\nsecond' "a prompt: written to the state file"
eq "$(git -C "$HQ" status --porcelain)" "" "a prompt: nothing written into its worktree"

reset; mkdir -p "$STATE"; : > "$STATE/my-change.claude"
run "" "" my-change
contains "$(log)" "LOADOUT_HQ_MUX=tmux claude --resume my-change; exec /bin/zsh" "its conversation was started: a new session resumes it"
lacks "$(log)" "--name" "its conversation was started: no second conversation"

reset; mkdir -p "$STATE"; : > "$STATE/my-change.claude"
run "" "" -p "go on" my-change
contains "$(log)" "claude --resume my-change \"\$(cat $STATE/my-change.prompt)\"" "resumed with a prompt: the prompt is its next message"

reset
run "" "" my-change
[[ -e "$STATE/my-change.claude" ]] && ok "a new conversation: remembered" || bad "a new conversation: remembered"

### --list and --drop ###
echo "--list and --drop"
reset
run "" "" --list
eq "$(cat "$WORK/out")" "no sessions in loadout-hq" "--list, no sessions: says so"
reset
run "" "" clean-one; run "" "" dirty-one; run "" "" ahead-one
print wip >> "$BARE/all_worktrees/dirty-one/AGENTS.md"
print new >> "$BARE/all_worktrees/ahead-one/AGENTS.md"; g -C "$BARE/all_worktrees/ahead-one" commit -qam ahead
run "" "" --list
out=$(cat "$WORK/out")
contains "$out" "clean-one" "--list: names each session"
eq "$(grep -c '^main ' <<<$out)" "0" "--list: not the default branch's worktree"
contains "$(grep '^clean-one' <<<$out)" "closed  0 commit(s) origin/main lacks" "--list: a clean, closed session"
contains "$(grep '^dirty-one' <<<$out)" "uncommitted changes" "--list: uncommitted changes"
contains "$(grep '^ahead-one' <<<$out)" "1 commit(s) origin/main lacks" "--list: commits origin/main lacks"
print -r -- "$BARE/all_worktrees/clean-one" > "$WORK/tmux-session"
run "" "" --list
contains "$(grep '^clean-one' <$WORK/out)" " open " "--list: an open session"
rm "$WORK/tmux-session"

mkdir -p "$STATE"; : > "$STATE/clean-one.claude"
run "" "" --drop clean-one
contains "$(cat "$WORK/out")" "dropped 'clean-one'" "--drop: says what it dropped"
[[ ! -e "$BARE/all_worktrees/clean-one" ]] && ok "--drop: worktree gone" || bad "--drop: worktree gone"
git -C "$BARE" show-ref --verify --quiet refs/heads/clean-one && bad "--drop: branch gone" || ok "--drop: branch gone"
[[ ! -e "$STATE/clean-one.claude" ]] && ok "--drop: state gone" || bad "--drop: state gone"
contains "$(cat "$WORK/out")" "other repos stay" "--drop: says other repos' worktrees stay"

run "" "" --drop dirty-one
eq "$?" "1" "--drop, uncommitted changes: refused"
contains "$(cat "$WORK/out")" "AGENTS.md" "--drop, uncommitted changes: lists them"
run "" "" --drop ahead-one
eq "$?" "1" "--drop, commits origin/main lacks: refused"
contains "$(cat "$WORK/out")" "ahead" "--drop, commits origin/main lacks: lists them"
[[ -d "$BARE/all_worktrees/ahead-one" ]] && ok "--drop refused: worktree kept" || bad "--drop refused: worktree kept"
run "" "" --drop --force ahead-one
[[ ! -e "$BARE/all_worktrees/ahead-one" ]] && ok "--drop --force: dropped anyway" || bad "--drop --force: dropped anyway"
run "" "" --drop --force dirty-one
[[ ! -e "$BARE/all_worktrees/dirty-one" ]] && ok "--drop --force, uncommitted: dropped anyway" || bad "--drop --force, uncommitted: dropped anyway"

run "" "" open-one; print -r -- "$BARE/all_worktrees/open-one" > "$WORK/tmux-session"
run "" "" --drop open-one
eq "$?" "1" "--drop, session open: refused"
contains "$(cat "$WORK/out")" "close its session first" "--drop, session open: says so"
rm "$WORK/tmux-session"
run "" "" --drop nothing-here
contains "$(cat "$WORK/out")" "no session named 'nothing-here'" "--drop, no such session: says so"
run "" "" --drop main
eq "$?" "1" "--drop main: refused"
[[ -d "$BARE/all_worktrees/main" ]] && ok "--drop main: main's worktree kept" || bad "--drop main: main's worktree kept"

### a new Rex session ###
echo "Rex: a new session"
reset
run "" block:1 my-change
contains "$(log)" "rex new my-change -c $HQ --window agent --interactive --json -- zsh -c LOADOUT_HQ_SESSION=my-change LOADOUT_HQ_MUX=rex claude --name my-change; exec /bin/zsh" "opens a Rex session in loadout-hq, telling claude, a new conversation named my-change"
eq "$(cat "$STATE/my-change.rex-session")" "session:new" "keeps its id in the state folder"
eq "$(git -C "$HQ" branch --show-current)" "my-change" "its own worktree too"
contains "$(log)" "rex do session.select session_id=session:new" "switches to it"
lacks "$(log)" "tmux" "never calls tmux"

reset; print '{"label":"my-change"}' > "$WORK/labels"
run "" block:1 my-change
eq "$?" "1" "the label is another session's: refused"
lacks "$(log)" "rex new" "the label is another session's: nothing opened"

reset; mkdir -p "$STATE"; print session:gone > "$STATE/my-change.rex-session"
run "" block:1 my-change
contains "$(log)" "rex new my-change " "its session is gone: a new one"
eq "$(cat "$STATE/my-change.rex-session")" "session:new" "and its id replaces the old one"

reset; touch "$WORK/no-remote"
run "" block:1 my-change
eq "$?" "0" "switching refused: not a failure"
[[ $OSTYPE == darwin* ]] && key=cmd+k || key=ctrl+k
contains "$(cat "$WORK/out")" "switch to it with $key" "switching refused: says how to switch, with this OS's key"

### an open Rex session ###
echo "Rex: a session already open"
open_session() {
  reset
  mkdir -p "$STATE"; print session:mine > "$STATE/my-change.rex-session"; print session:mine > "$WORK/open"
}

open_session
run "" block:1 my-change
lacks "$(log)" "rex new" "no second session"
contains "$(log)" "rex do session.select session_id=session:mine" "switches to it"
eq "$(sent)" "" "no prompt: nothing sent"

open_session; touch "$WORK/claude"
run "" block:1 -p $'one\ntwo' my-change
eq "$(sent)" $'\e[200~one\ntwo\e[201~\r' "claude running: the prompt pasted, then Enter"
contains "$(log)" "rex send -s session:mine -b block:7 " "into the agent window's block"

open_session
run "" block:1 -p "rm -rf nothing" my-change
eq "$(sent)" "" "claude not running: nothing typed into the shell"
contains "$(cat "$WORK/out")" "prompt not sent" "claude not running: says so"

### start-home-session itself ###
echo "start-home-session's own arguments"
for args in "loadout-hq start-dotfiles-change" "loadout-hq start-dotfiles-change lower" "loadout-hq start-dotfiles-change 9X" "loadout-hq start-dotfiles-change A-B"; do
  HOME="$H" PATH="$H/.local/bin:$BIN:$PATH" FUNCTIONS="$FUNCTIONS" zsh -f -c '
    fpath=($FUNCTIONS $fpath); autoload -Uz start-home-session; start-home-session ${=1} --list' _ "$args" > "$WORK/out" 2>&1
  contains "$(cat "$WORK/out")" "usage: start-home-session" "'$args': no valid variable prefix, refused"
done

### a second home: start-t2-change ###
echo "a second home: start-t2-change"
BARE2="$H/Repos/gh/josemiguelo/omarchy-t2-hq"; STATE2="$H/.local/state/omarchy-t2-hq"
run_t2() {
  local tmux_val="$1" rex_val="$2"; shift 2
  HOME="$H" PATH="$H/.local/bin:$BIN:$PATH" TMUX="$tmux_val" REX_BLOCK="$rex_val" \
    SHELL=/bin/zsh FUNCTIONS="$FUNCTIONS" zsh -f -c '
      fpath=($FUNCTIONS $fpath)
      autoload -Uz start-t2-change
      start-t2-change "$@"
    ' _ "$@" > "$WORK/out" 2>&1
}
reset
run_t2 "" "" t2-topic
contains "$(cat "$WORK/out")" "start-t2-change: no bare clone of omarchy-t2-hq" "no omarchy-t2-hq: its own command and home named"
g init -q "$WORK/origin2"; print t2 > "$WORK/origin2/AGENTS.md"; g -C "$WORK/origin2" add -A; g -C "$WORK/origin2" commit -qm one
g clone -q --bare "$WORK/origin2" "$BARE2"
g -C "$BARE2" config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
g -C "$BARE2" worktree add -q "$BARE2/all_worktrees/main" main
reset
run_t2 "" "" t2-topic
contains "$(log)" "tmux new-session -d -s t2-topic -n agent -c $BARE2/all_worktrees/t2-topic T2_HQ_SESSION=t2-topic T2_HQ_MUX=tmux claude --name t2-topic" "opens in its own home, telling claude that home"
eq "$(git -C "$BARE2/all_worktrees/t2-topic" branch --show-current)" "t2-topic" "its own home's worktree and branch"
[[ -e "$STATE2/t2-topic.claude" && ! -e "$STATE/t2-topic.claude" ]] && ok "its own state folder" || bad "its own state folder"
[[ ! -e "$BARE/all_worktrees/t2-topic" ]] && ok "the other home untouched" || bad "the other home untouched"
[[ $(log) != *LOADOUT_HQ_* ]] && ok "none of loadout-hq's variables" || bad "none of loadout-hq's variables"
run_t2 "" "" --list
contains "$(cat "$WORK/out")" "t2-topic" "--list: its own sessions"
run "" "" --list
lacks "$(cat "$WORK/out")" "t2-topic" "the other home's --list: not them"
print -r -- "$BARE2/all_worktrees/t2-topic" > "$WORK/tmux-session"
run "" "" t2-topic
contains "$(cat "$WORK/out")" "start-dotfiles-change: a tmux session named 't2-topic' is open, not in its loadout-hq worktree" "a name the other home holds: refused"
rm "$WORK/tmux-session"
g -C "$BARE2" worktree remove --force "$BARE2/all_worktrees/t2-topic"; g -C "$BARE2" branch -qD t2-topic

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
