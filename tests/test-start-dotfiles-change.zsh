#!/usr/bin/env zsh
# Tests loadouts/zsh/home/private_dot_config/zsh/functions/start-dotfiles-change:
# which multiplexer it opens the session in, its name, and a prompt for a
# session already open. `try`, `tmux`, `rex`, `pgrep` and the tmux scripts are
# fakes that log their arguments, in a throwaway $HOME, so no real session is
# touched; jq is the real one. Run: tests/test-start-dotfiles-change.zsh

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
FOLDER="$WORK/2026-01-02-my-change"
mkdir -p "$H/.local/bin" "$H/.local/share/workflow-skills" "$BIN"
print agents > "$H/.local/share/workflow-skills/NEW-LOADOUT-SESSION-AGENTS.md"
print '{}' > "$H/.local/share/workflow-skills/NEW-LOADOUT-SESSION-SETTINGS.json"
for name in tmux-ensure-server tmux-goto; do
  print -r -- "#!/bin/sh
echo \"$name \$*\" >> $WORK/log" > "$H/.local/bin/$name"
  chmod +x "$H/.local/bin/$name"
done

# tmux: has-session succeeds when $WORK/tmux-session exists.
cat > "$BIN/tmux" <<EOF
#!/bin/sh
echo "tmux \$*" >> $WORK/log
[ "\$1" = has-session ] && { [ -e $WORK/tmux-session ]; exit; }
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
  rm -rf -- "$WORK"/{log,sent,open,labels,claude,no-remote,tmux-session} "$FOLDER"
  mkdir -p "$FOLDER"
  : > "$WORK/log"
}
# run TMUX REX_BLOCK ARGS...: the function in a fresh zsh, `try` going to $FOLDER.
run() {
  local tmux_val="$1" rex_val="$2"; shift 2
  HOME="$H" PATH="$H/.local/bin:$BIN:$PATH" TMUX="$tmux_val" REX_BLOCK="$rex_val" \
    SHELL=/bin/zsh FUNCTIONS="$FUNCTIONS" FOLDER="$FOLDER" zsh -f -c '
      try() { cd "$FOLDER" }
      fpath=($FUNCTIONS $fpath)
      autoload -Uz start-dotfiles-change
      start-dotfiles-change "$@"
    ' _ "$@" > "$WORK/out" 2>&1
}
log() { cat "$WORK/log" }
sent() { cat "$WORK/sent" 2>/dev/null }

### tmux ###
echo "tmux: outside tmux and Rex, inside tmux, and tmux inside Rex"
for case in ":" "fake:" "fake:block:1"; do
  reset
  mkdir -p "$FOLDER/.claude"; print session:old > "$FOLDER/.claude/rex-session"
  run "${case%%:*}" "${case#*:}"
  contains "$(log)" "tmux new-session -d -s my-change -n agent -c $FOLDER claude; exec /bin/zsh" "[$case] opens a tmux session"
  lacks "$(log)" "rex " "[$case] never calls rex"
  contains "$(log)" "tmux-goto =my-change" "[$case] goes to it"
  [[ ! -e "$FOLDER/.claude/rex-session" ]] && ok "[$case] forgets an old Rex session" || bad "[$case] forgets an old Rex session"
done

### a new Rex session ###
echo "Rex: a new session"
reset
run "" block:1
contains "$(log)" "rex new my-change -c $FOLDER --window agent --interactive --json -- zsh -c claude; exec /bin/zsh" "opens a Rex session running claude"
eq "$(cat "$FOLDER/.claude/rex-session")" "session:new" "keeps its id in .claude/rex-session"
contains "$(log)" "rex do session.select session_id=session:new" "switches to it"
lacks "$(log)" "tmux" "never calls tmux"
eq "$(cat "$FOLDER/AGENTS.md")" "agents" "copies the session's AGENTS.md"

reset
run "" block:1 -p $'first line\nsecond'
contains "$(log)" 'claude "$(cat .claude/start-prompt.md)"; exec /bin/zsh' "a prompt: claude reads it from the file"
eq "$(cat "$FOLDER/.claude/start-prompt.md")" $'first line\nsecond' "a prompt: written to the file"

reset; print '{"label":"my-change"}' > "$WORK/labels"
run "" block:1
contains "$(log)" "rex new 2026-01-02-my-change " "the name is taken: keeps the date"

reset; mkdir -p "$FOLDER/.claude"; print session:gone > "$FOLDER/.claude/rex-session"
run "" block:1
contains "$(log)" "rex new my-change " "the folder's session is gone: a new one"
eq "$(cat "$FOLDER/.claude/rex-session")" "session:new" "and its id replaces the old one"

reset; touch "$WORK/no-remote"
run "" block:1
eq "$?" "0" "switching refused: not a failure"
[[ $OSTYPE == darwin* ]] && key=cmd+k || key=ctrl+k
contains "$(cat "$WORK/out")" "switch to it with $key" "switching refused: says how to switch, with this OS's key"

### an open Rex session ###
echo "Rex: a session already open"
open_session() {
  reset
  mkdir -p "$FOLDER/.claude"; print session:mine > "$FOLDER/.claude/rex-session"; print session:mine > "$WORK/open"
}

open_session
run "" block:1
lacks "$(log)" "rex new" "no second session"
contains "$(log)" "rex do session.select session_id=session:mine" "switches to it"
eq "$(sent)" "" "no prompt: nothing sent"

open_session; touch "$WORK/claude"
run "" block:1 -p $'one\ntwo'
eq "$(sent)" $'\e[200~one\ntwo\e[201~\r' "claude running: the prompt pasted, then Enter"
contains "$(log)" "rex send -s session:mine -b block:7 " "into the agent window's block"

open_session
run "" block:1 -p "rm -rf nothing"
eq "$(sent)" "" "claude not running: nothing typed into the shell"
contains "$(cat "$WORK/out")" "prompt not sent" "claude not running: says so"

echo
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
