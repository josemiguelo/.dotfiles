(($+commands[workmux])) || return

# Pick workmux's backend for every invocation, including non-interactive ones
# that bypass the workmux() function below entirely (e.g. a Neovim plugin's
# overseer tasks, which exec workmux directly): Rex in a Rex terminal that
# isn't running tmux, tmux everywhere else. Left to itself, workmux detects the
# backend from $TMUX/$KITTY_WINDOW_ID/etc., and a process with no $TMUX (nvim
# running directly in a kitty tab, no tmux involved at all) gets detected as
# "kitty" and refuses session mode outright -- even though a tmux server is
# reachable on the default socket regardless of what terminal launched the
# process. $TMUX wins over $REX_BLOCK: tmux inside a Rex terminal has both.
if [[ -z "$TMUX" && -n "$REX_BLOCK" ]]; then
  export WORKMUX_BACKEND=rex
else
  export WORKMUX_BACKEND=tmux
fi

# workmux() stays a zsh function because it shadows the workmux command: only
# the shell can put a function in front of it. `open` and `add` go to
# workmux-run (loadouts/workmux), which adds -s in tmux or a Rex terminal and
# bootstraps into tmux anywhere else. remove and merge get a session of their
# own in a Rex terminal on Linux (below), set up here: a bun process in the
# terminal's foreground group would be killed with it, handing the prompt back
# while workmux still reads the terminal.
# Every other subcommand goes straight to workmux, without starting bun.
#
# No `exec` anywhere in here: this function runs in the interactive shell's
# own process (unlike a script, which gets its own disposable one), so
# replacing it would close the terminal once the tmux workflow ends instead
# of returning to the prompt.
workmux() {
  case "$1" in
  open | add)
    "$HOME/.local/bin/workmux-run" "$@"
    ;;

  # Run from inside the session it removes, these close that session before
  # they're done, and a Linux Rex server then kills the terminal's foreground
  # process group: workmux dies after its pre-remove hooks and leaves the
  # worktree and branch. setsid puts it in a session of its own, still on this
  # terminal so its questions are answered here. The terminal's Ctrl-C, Ctrl-\
  # and Ctrl-Z would reach only the setsid waiting for it, and give the prompt
  # back with workmux still reading the terminal: they're ignored, by setsid and
  # by workmux after it (env's, since zsh starts a program with Ctrl-Z's signal
  # back to its default even under `trap ''`). macOS's server spares it, and has
  # no setsid.
  remove | rm | merge)
    # In a Herdr terminal workmux-run also closes the removed worktrees'
    # spaces (workmux knows nothing of Herdr). mux-which is the herdr
    # loadout's: where it's missing, or the terminal isn't Herdr, nothing
    # changes. It runs the same workmux, in this terminal's foreground.
    if [[ -x "$HOME/.local/bin/mux-which" && "$("$HOME/.local/bin/mux-which" 2>/dev/null)" == herdr ]]; then
      "$HOME/.local/bin/workmux-run" "$@"
    elif [[ -z "$TMUX" && -n "$REX_BLOCK" && "$OSTYPE" == linux* ]]; then
      env --ignore-signal=INT --ignore-signal=QUIT --ignore-signal=TSTP \
        setsid -w "$(whence -p workmux)" "$@"
    else
      command workmux "$@"
    fi
    ;;

  *)
    command workmux "$@"
    ;;
  esac
}
