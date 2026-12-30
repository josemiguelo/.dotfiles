(( $+commands[workmux] )) || return

# A function because it shadows the workmux command. workmux makes, merges and
# removes the worktrees; workmux-run also opens and closes their Herdr spaces.
# No exec: it runs in the interactive shell's own process.
workmux() {
  case "$1" in
  open | add | remove | rm | merge) "$HOME/.local/bin/workmux-run" "$@" ;;
  *) command workmux "$@" ;;
  esac
}
