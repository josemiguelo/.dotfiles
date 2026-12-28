# Herdr

The Herdr desktop app (`herdrdev/herdr-app`, not its TUI: brew's `herdr` formula and the AUR's `herdr` are that one) and herdr-core, the server its terminals run in. `loadouts/herdr/herdr.loadout.ts` installs them: the `herdr-app` cask on macOS (Apple Silicon only), on Omarchy `omarchy-install-ai-herdr`, which runs Herdr's own installer (needs Vulkan), fixes the icon, writes Omarchy's `keys.json`, opens the app and picks its Omarchy theme; herdr-core with Herdr's installer on both, where the app keeps it current.

## A third multiplexer

Herdr is a third backend beside tmux and Rex: it owns the sessions and tabs, workmux only makes the worktrees (`workmux add --headless`, `workmux merge --cleanup`; workmux has no Herdr backend). Nothing runs tmux inside Herdr.

- **Which one a terminal is in** (`#mux`, `lib/mux.ts`, `resolveMux()`): `$LOADOUT_MUX` (`tmux`, `rex` or `herdr`) wins; else `$TMUX` is tmux, the innermost layer; else exactly one of `$HC_TERMINAL_ID` (Herdr), `$REX_BLOCK` (Rex), `$KITTY_WINDOW_ID` (tmux: kitty has no sessions of its own). Two of them, or none, is an error naming `LOADOUT_MUX`: no guess. The rule is read here and nowhere else; `mux-which` prints the answer for what can't import `#mux` (shell scripts, Neovim), exit 1 with the fix on stderr when there is none. A pane's shell publishes its idle flag (`.zshrc`) in a file named by `$TMUX_PANE`, `$REX_BLOCK` or `$HC_TERMINAL_ID`.
- **`herdr-open`** (`loadouts/herdr/.loadout/bin/herdr-open.ts`): `herdr-open worktree <path> [--config <file>] [--agent <command>] [--select]` makes the worktree's space, named like workmux's session (`<project> <worktree>`), with a tab per window of its `.workmux.yaml` (or of `--config`'s file, a layout kept at the repo's root), and prints the space's id; one that's open is left alone. `herdr-open close <path>` closes it. A tab is one terminal, so a window with several panes is an error; `<agent>` in a command needs `--agent`. Herdr's window has to be open: spaces and tabs are made only through it.

## What a script drives

`herdr-app do <command> --arg value` (`herdr-app commands` lists them; a list argument is JSON), `herdr-app ls` (spaces, tabs, terminals) and `hc` (terminals: `hc get <t>` has the pid and foreground process, `hc send`, `hc keys`). A terminal has `$HC_TERMINAL_ID`, `$HC_TERMINAL_SOCKET` and `$HC_SCOPE`, and the core's login environment: the caller's isn't forwarded, so a variable a command needs goes in its command line. A tab's `argv` runs in a login interactive zsh that stays open when the command ends. A tab made from inside a terminal outlives it. A program shows an agent status only if it writes OSC 7501 (`idle`, `working`, `done`, `blocked`, `error`; an optional `app=`). Claude Code does; Cursor's `agent` doesn't, so `herdr-agent-status` (below) reports for it.

## Cursor's agent status

`herdr-agent-status <state> [--app <name>]` (`loadouts/herdr/.loadout/bin/herdr-agent-status.ts`) writes the OSC 7501 report to the terminal above it. `~/.cursor/hooks.json` (`loadouts/herdr/home/dot_cursor/hooks.json`) calls it: `sessionStart` is `idle`, `beforeSubmitPrompt` `working`, `stop` `done`. A hook has no terminal of its own, so `/dev/tty` isn't there for it; the command walks up its parents (`ps`) to the first on a terminal, the tab the agent runs in, and writes to that device (`#herdr`'s `ancestorTty`). Outside a Herdr terminal (`$HC_TERMINAL_ID` unset) it does nothing, and a report that can't be made says why on stderr and exits 0: a status never fails the hook. Print mode (`agent -p`) fires only `sessionStart` and `sessionEnd`. There is no `blocked` report: a permission prompt shows `working`. A workspace Cursor hasn't been told to trust (`--trust`, or its first-run question) starts no session, so no hook runs.

## The agent skill

`herdr-core-skill` (`loadouts/herdr/.loadout/herdr-core-skill.ts`) checks that the `herdr-core` agent skill is installed as `herdr-core-skill.md` beside it has it, and installs it: one copy in `~/.agents/skills/herdr-core` (Codex, Gemini CLI, Antigravity) and a link to it in `~/.claude/skills` (Claude Code). It applies in every repo. Its rule: inside Herdr (`mux-which` prints `herdr`) an agent runs sub-agents, background tasks and long commands with `hc`; in tmux, Rex or anywhere else it uses its own, and `hc` only when asked by name. It takes the place, and the name, of the skill in herdr-core's repo, which prefers `hc` everywhere and asks when it isn't in Herdr. The manuals are Herdr's (`hc --skill`, `herdr-app --skill`), always the installed version's; Herdr puts nothing in an agent's context by itself.

## The app's settings

`herdr-settings` (`loadouts/herdr/.loadout/herdr-settings.ts`) sets the keys of `~/.config/herdr-app/settings.json` (or `$HERDR_APP_HOME`'s) a machine names, each on its own: `herdrSettings({ telemetry: false, updates: "off", font: "FiraCode Nerd Font Mono", fontSize: 12 })`, any of the four. The app writes the same file (zoom, sounds, what Settings changes), so chezmoi doesn't own it: the other keys stay, and a running app may rewrite the file, so a change shows from its next start. It runs after `herdr-app`, in the later phase. macOS sets `updates: "off"`, as Herdr advises for a Homebrew cask (brew updates it); Linux leaves the app's own updater on, since the curl install has no other. Tracked under `~/.config/herdr-app`: this, the scratch terminal's mods and its key (below). The rest is the app's runtime state and built-ins. Layouts, `programs.json` and other mods of your own go in `loadouts/herdr/home/private_dot_config/herdr-app/` when there are some.

## The Omarchy theme

On Omarchy, Herdr follows the current Omarchy theme in light and dark (`herdr-omarchy-theme`); elsewhere it keeps its own, Paper and Graphite. Omarchy writes the current theme's colors to one Herdr theme, `~/.config/herdr-app/themes/omarchy.json`, on every theme change, but selects it only when it installs Herdr, for the mode it's in: the other mode stays on Herdr's default.

- **The selection:** the hook `~/.config/omarchy/hooks/theme-set.d/herdr-app` selects it after every theme change, so each mode is set the first time it's used. A theme picked by hand in Herdr's settings lasts until then.

## The active tab's border

On Omarchy, a border in the theme's accent goes around the active tab (`herdr-active-tab`): its background is nearly the tab bar's (1.05:1 in Catppuccin Latte), and no Herdr setting marks it otherwise. Herdr shows the layout `marked`, a copy of its `main` whose tab bar is the mod `marked-tabs`, a copy of `sheet-tabs` with the border.

- **Herdr's updates arrive:** the script makes both from the installed files, and its check says no when they've changed: `loadout script run herdr-active-tab` (Herdr open). When an update changes the very code the border goes into, the script fails and names it: fix `EDITS` in `loadouts/herdr/.loadout/herdr-active-tab.ts`.
- **Don't edit the copies:** the script overwrites them. `herdr-app do layout.switch --name main` shows Herdr's own.

## The scratch terminal

A floating shell for each space: `cmd-shift-s` on macOS, `ctrl-shift-s` on Omarchy (or "Scratch terminal" in Herdr's palette) opens a dialog with the current space's own shell, started in the space's folder (the local home for a remote space); the same key closes it. The shell is named `scratch-<space id>` and lives in herdr-core, so it outlives the dialog and keeps its state. The dialog closes when the focused space changes, not on a click beside it; with another space's dialog open, the key closes it and opens this space's. Two mods, `loadouts/herdr/home/private_dot_config/herdr-app/mods/`: `scratch` (finds or starts the shell, opens the dialog, toggles) and `scratch-bar` (its title bar: `x` closes).

- **A dialog, not a window:** Herdr gives the keyboard to a dialog's terminal as it opens, so typing, paste and input methods work as in a tab. A draggable `kind: "window"` never gets it: only a click focuses its terminal, and `pane.focus` says "no such pane" ([herdr-app#781](https://github.com/herdrdev/herdr-app/issues/781); [#995](https://github.com/herdrdev/herdr-app/pull/995) would let it, and the scratch terminal be a window again). The dialog dims the app and stays centered, at 75% of the app's window each way.
- **The launcher is a window** (`overlay` in `scratch/mod.json`): `mod.open` shows the mod in an overlay of its own, a dialog by default, and closing a dialog after opening the scratch one takes the keyboard from its terminal.
- **The look:** while the `omarchy` layout shows, it's drawn like that layout's tiles, square with a border in the theme's accent, and so are My commands and Attach; with any other layout the three have Herdr's own frame. Those two draw it themselves in both cases (`"frame": "none"` in their `mod.json`).
- **A finished shell:** Herdr closes a dialog when its terminal ends, and `hc get` still returns finished terminals, so the mod reuses a shell only while it's `live`.
- **The key:** `herdr-keys` (`loadouts/herdr/.loadout/herdr-keys.ts`) adds the chords a machine names to keys.json's `global` section, `herdrKeys({ global: { "cmd-shift-s": "mod.open:scratch" } })`, and keeps every other chord: a keys.json with any edit stops getting Herdr's new default shortcuts. It refuses to make the file (one holding only these chords would replace all the defaults): Herdr writes it on first start. macOS binds `cmd-shift-s`, `ctrl-cmd-a` and `ctrl-cmd-p`; Omarchy `ctrl-shift-s`, `ctrl-shift-a` and `ctrl-shift-m`, free in Herdr's Linux keys, Omarchy's keys.json and Hyprland's binds. `omarchy-refresh-herdr-app` (Omarchy's Herdr installer, and a migration now and then) replaces keys.json with Omarchy's: `herdr-keys`' check then reports the chords missing, and `loadout script run herdr-keys` adds them back.

## My commands

The command palette's registry (`~/.config/command-palette/commands` and `commands.local`, as kitty's `ctrl+cmd+p` and Rex's palette read them) as the `commands` mod: from Herdr's palette ("My commands") or `ctrl-cmd-p` on macOS and `ctrl-shift-m` on Omarchy (the profiles' `herdrKeys`). One filtered list of the registry's names and descriptions, read fresh each time it opens, so an edit shows at once. Picking one asks what the line needs, as Rex does: one titled question each for a line that lists them (every answer needed), one line of arguments otherwise (enter alone: none), nothing for `no-args`; esc goes back, or closes. It then runs `zsh -ic "<command> <arguments>"` in a new tab of the current space, in the focused terminal's folder. The tab ends when the command succeeds; when it fails it says `exited <status>` and waits for a key. A tab of that name already there gets a number after it.

`herdr-commands list` and `herdr-commands run --space <id> --folder <dir> --name <name> --command <line> (--args <text> | --answer <text>...)` hold the logic (the parsing, the quoting, the tab's script); the mod is only the dialog. The tab's script waits for the tab's id before it runs, so a success can close its own tab. `COMMAND_PALETTE_COMMANDS` points at another registry, as for `command-palette`.

## The attach picker

The counterpart of tmux's attach picker (kitty's `ctrl+cmd+a`): the `attach` mod, from the palette ("Attach: spaces, worktrees, folders") or `ctrl-cmd-a` on macOS and `ctrl-shift-a` on Omarchy (the profiles' `herdrKeys`). One filtered list in three sections: the open spaces (the shown one marked), the worktrees of the focused terminal's repo that have no space, and zoxide's folders (score 2 or more) that no space or worktree already is. Type to filter (every word must match the name or path), up/down to move, `ctrl-j`/`ctrl-k` to jump a section, enter to open, esc to close.

The mod is only the dialog. `herdr-attach list [--cwd <dir>]` makes the entries as JSON and `herdr-attach open (space|worktree|dir) <value>` does what picking one means: shows a space; makes a worktree's space as `herdr-open worktree` does and shows it; shows the space named after a folder, or makes one with a shell in it. Worktree spaces are labelled `<project> <worktree>` like workmux's sessions, and a folder counts as open when a space is in it, whatever it's called.

## loadout-hq sessions

`start-dotfiles-change` (`#home-session`) opens a session in Herdr when `#mux` says the terminal is Herdr's (a terminal it can't classify, or tmux inside Herdr, keeps the tmux and Rex paths). The session is a space named after it, in the session's worktree of loadout-hq, with one tab, `agent`, running claude with `LOADOUT_HQ_MUX=herdr`; the conversation is named and resumed as in tmux. Run again with the same name, it shows the space again; `-p` pastes the prompt (`hc send`) only while claude runs in the agent tab. A space of that name in another folder is refused. `--list` and `--drop` count a space as an open session, so `--drop` refuses it.

`herdr-open tab --space <label> --name <tab> --folder <dir> [--command <command>] [--select]` adds a tab to a space: the user's window on a feature worktree (`docs/worktrees.md` in loadout-hq). It refuses a taken name. Finishing a session closes the space with `herdr-open close --label <session>`.

## Opening a worktree

workmux has no Herdr backend, so in a Herdr terminal `workmux add` and `open` (the shell's `workmux()` sends both to `workmux-run`) make no tmux session; they show the worktree as a space (`herdr-open worktree`).

- `workmux add <branch> …`: `workmux add --headless --json` makes the worktree (file operations and hooks included), then its space is made and shown. `-a/--agent <command>` is what `<agent>` stands for in the layout, and `-b/--background` leaves the space unshown; both are Herdr's, since a headless add takes neither. Every other argument is workmux's.
- `workmux open <name> [--config <file>] [-b]`: the folder comes from `workmux path <name>`; a space already open is shown, never rebuilt, so its tabs keep their work. Any other flag (`--continue`, `--new`, `-s`, `--prompt`…) or a second name is an error that names it: Herdr has no counterpart, and a flag is never dropped quietly.
- The layout is the worktree's `.workmux.yaml`, else workmux's global config (`$XDG_CONFIG_HOME/workmux/config.yaml`), as workmux layers them. `<agent>` is `--agent`, else the config's own `agent`, else the global one; a layout that needs it and finds none is an error.
- A terminal #mux can't classify keeps the other paths (tmux, Rex, none).

## Removing a worktree

`workmux remove`, `rm` and `merge` close a worktree's tmux window or session themselves and know nothing of Herdr. In a Herdr terminal the shell's `workmux()` (`workmux.plugin.zsh`) sends them through `workmux-run`, which lists the project's worktrees first, runs the real command, and closes the space of each worktree that's gone after it (`herdr-open close --label "<project> <worktree>" --if-open`): by label, since git can't name a worktree whose folder is deleted. A worktree workmux keeps (`merge_keep`) keeps its space. `herdr-open close` also takes a path; `--if-open` makes a space that isn't open, or Herdr's window being closed, no error. The shell asks `mux-which` whether it's in Herdr, so a machine without the herdr loadout is unchanged. A global `pre_remove` hook wouldn't do: workmux runs only the project's own `pre_remove` when it has one. Calls that don't come through the shell function (Neovim tasks run `workmux` directly) close nothing.

## Tests

`tests/mux.test.ts` (`#mux`), `tests/mux-which.test.ts`, `tests/herdr-open.test.ts` (`herdr-open` and `#herdr`'s `tabsFor`, with a fake `herdr-app`) and `tests/herdr-agent-status.test.ts` (on a pty of its own): `loadout bun test tests/mux.test.ts tests/mux-which.test.ts tests/herdr-open.test.ts tests/herdr-agent-status.test.ts`; `tests/test-herdr-settings.sh`, `tests/test-herdr-keys.sh` and `tests/test-herdr-core-skill.sh` cover `herdr-settings`, `herdr-keys` and `herdr-core-skill`; `tests/test-herdr-omarchy-theme.sh` and `tests/test-herdr-active-tab.sh` cover those two.
