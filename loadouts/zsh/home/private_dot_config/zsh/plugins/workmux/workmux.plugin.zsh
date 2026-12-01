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

# In tmux or a Rex terminal, `open` and `add` only need -s. Anywhere else the
# backend is tmux, and `workmux add`/`open` both refuse session mode outside it
# ("Session mode ... only supported with tmux"). Wrap both specifically:
# - open: outside both, hand off to tmux-workmux-open (shared with the
#   tmux-attach picker), which bootstraps into tmux to run it.
# - add: outside both, do the slow part (checkout, hooks, file ops) headless
#   under a gum spinner first — headless needs no backend at all, sidestepping
#   the error entirely — then hand off the same way.
# remove and merge get a session of their own in a Rex terminal on Linux (below).
# Every other subcommand passes straight through.
#
# No `exec` anywhere in here: this function runs in the interactive shell's
# own process (unlike a script, which gets its own disposable one), so
# replacing it would close the terminal once the tmux workflow ends instead
# of returning to the prompt.
workmux() {
  case "$1" in
  open)
    shift
    # workmux finds a project's .workmux.yaml by walking up from the cwd, so it
    # only sees a worktree's own file from inside that worktree. From a folder
    # of worktrees (no repo above it, e.g. all_worktrees/), the file is missed
    # and the global config's windows are used instead. So pass the named
    # worktree's file explicitly, unless the caller already gave --config.
    local -a config_args=()
    if [[ -n "$1" && "$1" != -* && "$*" != *--config* && -f "$PWD/$1/.workmux.yaml" ]]; then
      config_args=(--config "$PWD/$1/.workmux.yaml")
    fi
    if [[ -n "$TMUX" || -n "$REX_BLOCK" ]]; then
      # -s forces session mode; safe even though it's already the configured
      # default, and matches tmux-workmux-open's same defensive choice.
      command workmux open -s "${config_args[@]}" "$@"
    else
      "$HOME/.local/bin/tmux-workmux-open" "${config_args[@]}" "$@"
    fi
    ;;

  add)
    shift

    if [[ -n "$TMUX" || -n "$REX_BLOCK" ]]; then
      command workmux add -s "$@"
      return
    fi

    # gum runs its arguments as a program, so the binary's own path: `command`
    # is a shell builtin, not a program gum can start.
    local json
    json=$(gum spin --title "Creating worktree..." --show-error -- "$(whence -p workmux)" add --headless --json "$@")
    # gum is the gum plugin's function: it drops the terminal's answers to gum's
    # exit-time queries, which would otherwise be typed into the new session.
    local rc=$?
    ((rc == 0)) || return $rc

    local handle
    handle=$(print -r -- "$json" | command jq -r '.handle // empty')
    if [[ -z "$handle" ]]; then
      print -u2 "workmux: couldn't determine the created worktree's handle from: $json"
      return 1
    fi

    "$HOME/.local/bin/tmux-workmux-open" "$handle"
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
    if [[ -z "$TMUX" && -n "$REX_BLOCK" && "$OSTYPE" == linux* ]]; then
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
