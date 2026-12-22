# Herdr

The Herdr desktop app (`herdrdev/herdr-app`, not its TUI: brew's `herdr` formula and the AUR's `herdr` are that one) and herdr-core, the server its terminals run in. `loadouts/herdr/herdr.loadout.ts` installs them: the `herdr-app` cask on macOS (Apple Silicon only), Herdr's own installer on Linux (needs Vulkan); herdr-core with Herdr's installer on both, where the app keeps it current.

## A third multiplexer

Herdr is a third backend beside tmux and Rex: it owns the sessions and tabs, workmux only makes the worktrees (`workmux add --headless`, `workmux merge --cleanup`; workmux has no Herdr backend). Nothing runs tmux inside Herdr.

- **Which one a terminal is in** (`#mux`, `lib/mux.ts`, `resolveMux()`): `$LOADOUT_MUX` (`tmux`, `rex` or `herdr`) wins; else `$TMUX` is tmux, the innermost layer; else exactly one of `$HC_TERMINAL_ID` (Herdr), `$REX_BLOCK` (Rex), `$KITTY_WINDOW_ID` (tmux: kitty has no sessions of its own). Two of them, or none, is an error naming `LOADOUT_MUX`: no guess. The rule is read here and nowhere else; `mux-which` prints the answer for what can't import `#mux` (shell scripts, Neovim), exit 1 with the fix on stderr when there is none. A pane's shell publishes its idle flag (`.zshrc`) in a file named by `$TMUX_PANE`, `$REX_BLOCK` or `$HC_TERMINAL_ID`.
- **`herdr-open`** (`loadouts/herdr/.loadout/bin/herdr-open.ts`): `herdr-open worktree <path> [--config <file>] [--agent <command>] [--select]` makes the worktree's space, named like workmux's session (`<project> <worktree>`), with a tab per window of its `.workmux.yaml` (or of `--config`'s file, a layout kept at the repo's root), and prints the space's id; one that's open is left alone. `herdr-open close <path>` closes it. A tab is one terminal, so a window with several panes is an error; `<agent>` in a command needs `--agent`. Herdr's window has to be open: spaces and tabs are made only through it.

## What a script drives

`herdr-app do <command> --arg value` (`herdr-app commands` lists them; a list argument is JSON), `herdr-app ls` (spaces, tabs, terminals) and `hc` (terminals: `hc get <t>` has the pid and foreground process, `hc send`, `hc keys`). A terminal has `$HC_TERMINAL_ID`, `$HC_TERMINAL_SOCKET` and `$HC_SCOPE`, and the core's login environment: the caller's isn't forwarded, so a variable a command needs goes in its command line. A tab's `argv` runs in a login interactive zsh that stays open when the command ends. A tab made from inside a terminal outlives it. A program shows an agent status only if it writes OSC 7501 (Claude Code does; Cursor's `agent` doesn't, so its tab shows none).

## Tests

`tests/mux.test.ts` (`#mux`), `tests/mux-which.test.ts` and `tests/herdr-open.test.ts` (`herdr-open` and `#herdr`'s `tabsFor`, with a fake `herdr-app`): `loadout bun test tests/mux.test.ts tests/mux-which.test.ts tests/herdr-open.test.ts`.
