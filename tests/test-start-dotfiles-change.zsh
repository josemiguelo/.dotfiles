#!/usr/bin/env zsh
# Tests loadouts/zsh/home/private_dot_config/zsh/functions/start-dotfiles-change:
# which multiplexer it opens the session in, in loadout-hq, with what it tells
# claude, the conversation it starts or resumes, the names it refuses, the
# name it asks for on a terminal, and a prompt for a session already open.
# `tmux`, `rex`, `pgrep` and the tmux scripts are fakes that log their
# arguments, in a throwaway $HOME, so no real session is touched; jq is the
# real one. Run: tests/test-start-dotfiles-change.zsh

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
HQ="$H/Repos/gh/josemiguelo/loadout-hq/all_worktrees/main"
STATE="$H/.local/state/loadout-hq"
mkdir -p "$H/.local/bin" "$HQ" "$BIN"
print agents > "$HQ/AGENTS.md"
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

reset; mv "$HQ/AGENTS.md" "$WORK/AGENTS.md"
run "" "" my-change
contains "$(cat "$WORK/out")" "clone loadout-hq first" "no loadout-hq: says to clone it"
mv "$WORK/AGENTS.md" "$HQ/AGENTS.md"

### tmux ###
echo "tmux: outside tmux and Rex, inside tmux, and tmux inside Rex"
for case in ":" "fake:" "fake:block:1"; do
  reset
  run "${case%%:*}" "${case#*:}" my-change
  contains "$(log)" "tmux new-session -d -s my-change -n agent -c $HQ LOADOUT_HQ_SESSION=my-change LOADOUT_HQ_MUX=tmux claude --name my-change; exec /bin/zsh" "[$case] opens a tmux session in loadout-hq, telling claude, a new conversation named my-change"
  lacks "$(log)" "rex " "[$case] never calls rex"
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
eq "$(ls -A "$HQ")" "AGENTS.md" "a prompt: nothing written into loadout-hq"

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

### a new Rex session ###
echo "Rex: a new session"
reset
run "" block:1 my-change
contains "$(log)" "rex new my-change -c $HQ --window agent --interactive --json -- zsh -c LOADOUT_HQ_SESSION=my-change LOADOUT_HQ_MUX=rex claude --name my-change; exec /bin/zsh" "opens a Rex session in loadout-hq, telling claude, a new conversation named my-change"
eq "$(cat "$STATE/my-change.rex-session")" "session:new" "keeps its id in the state folder"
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

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
