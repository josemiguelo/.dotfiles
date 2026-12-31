# Herdr

The Herdr desktop app (`herdrdev/herdr-app`, not its TUI: brew's `herdr` formula and the AUR's `herdr` are that one) and herdr-core, the server its terminals run in. `loadouts/herdr/herdr.loadout.ts` installs them: the `herdr-app` cask on macOS (Apple Silicon only), on Omarchy `omarchy-install-ai-herdr`, which runs Herdr's own installer (needs Vulkan), fixes the icon, writes Omarchy's `keys.json`, opens the app and picks its Omarchy theme; herdr-core with Herdr's installer on both, where the app keeps it current.

## The multiplexer

Herdr owns spaces and tabs. workmux creates worktrees headless and handles their merges and removal.

- **Herdr terminals**: `$HC_TERMINAL_ID` identifies a Herdr terminal. `herdr-agent-context` and `herdr-agent-status` guard on it, `home-session --swap` records it as the session's target, and the shell publishes its idle flag in a file named by `$HC_TERMINAL_ID`.
- **`herdr-open`** (`loadouts/herdr/.loadout/bin/herdr-open.ts`): `herdr-open worktree <path> [--config <file>] [--agent <command>] [--select]` creates a space named `<project> <worktree>` and prints its id. It reuses an open space. Each window in the layout gets a tab, and a window with several panes is an error. Herdr's window has to be open to create spaces and tabs. `herdr-open close <path>` closes a worktree's space.

## What a script drives

`herdr-app do <command> --arg value` (`herdr-app commands` lists them; a list argument is JSON), `herdr-app ls` (spaces, tabs, terminals) and `hc` (terminals: `hc get <t>` has the pid and foreground process, `hc send`, `hc keys`). A terminal has `$HC_TERMINAL_ID`, `$HC_TERMINAL_SOCKET` and `$HC_SCOPE`, and the core's login environment: the caller's isn't forwarded, so a variable a command needs goes in its command line. A tab's `argv` runs in a login interactive zsh that stays open when the command ends. A tab made from inside a terminal outlives it. A program shows an agent status only if it writes OSC 7501 (`idle`, `working`, `done`, `blocked`, `error`; an optional `app=`). Claude Code does; Cursor's `agent` doesn't, so `herdr-agent-status` (below) reports for it.

## Cursor's agent status

`herdr-agent-status <state> [--app <name>]` (`loadouts/herdr/.loadout/bin/herdr-agent-status.ts`) writes the OSC 7501 report to the terminal above it. `~/.cursor/hooks.json` (`loadouts/herdr/home/dot_cursor/hooks.json`) calls it: `sessionStart` is `idle`, `beforeSubmitPrompt` `working`, `stop` `done`. A hook has no terminal of its own, so `/dev/tty` isn't there for it; the command walks up its parents (`ps`) to the first on a terminal, the tab the agent runs in, and writes to that device (`#herdr`'s `ancestorTty`). Outside a Herdr terminal (`$HC_TERMINAL_ID` unset) it does nothing, and a report that can't be made says why on stderr and exits 0: a status never fails the hook. Print mode (`agent -p`) fires only `sessionStart` and `sessionEnd`. There is no `blocked` report: a permission prompt shows `working`. A workspace Cursor hasn't been told to trust (`--trust`, or its first-run question) starts no session, so no hook runs.

## The agent skill and startup hooks

`herdr-core-skill` (`loadouts/herdr/.loadout/herdr-core-skill.ts`) checks that the `herdr-core` agent skill is installed as `herdr-core-skill.md` beside it has it, and installs it: one copy in `~/.agents/skills/herdr-core` (Codex, Gemini CLI, Antigravity) and a link to it in `~/.claude/skills` (Claude Code). It applies in every repo: an agent runs sub-agents, background tasks and long commands with `hc`. It takes the place, and the name, of the skill in herdr-core's repo, adding Antigravity sandbox rules, split placement and Codex sub-agent flags. The manuals are Herdr's (`hc --skill`, `herdr-app --skill`), always the installed version's.

On Omarchy, `herdr-agent-hooks` (`loadouts/herdr/.loadout/herdr-agent-hooks.ts`) installs global `SessionStart` hooks in `~/.gemini/config/hooks.json` (Antigravity, `"herdr-skills"` group), `~/.claude/settings.json` (Claude Code, 8 chunked slots for its 10,000-char per-hook cap), `~/.codex/hooks.json` (Codex, `additionalContextLimit: 16000`) and `~/.gemini/settings.json` (Gemini CLI, timeout in ms), keeping all other keys and hooks. Each calls `herdr-agent-context` (`loadouts/herdr/.loadout/bin/herdr-agent-context.ts`), which checks `$HC_TERMINAL_ID`: inside Herdr it injects the installed `herdr-core` skill plus live `hc --skill` and `herdr-app --skill` output; outside Herdr it emits an empty valid hook reply. macOS leaves the skill on demand without the startup hooks.

## The app's settings

`herdr-settings` (`loadouts/herdr/.loadout/herdr-settings.ts`) merges the keys of `~/.config/herdr-app/settings.json` (or `$HERDR_APP_HOME`'s) a machine names, leaf-by-leaf: `telemetry`, `updates`, `font`, `uiFont`, `fontSize`, `fontLigatures`, `zoom`, `sounds` (`enabled`, `done`, `blocked`), `terminalRtl`, `terminalLineHeight`, `terminalCellWidth`, `terminalScrollSpeed`, `minimumContrast`, `followDesktopWallpaper`, and per-layout `layouts.<name>` choices (such as `layouts.omarchy.*`). The app writes the same file (zoom, sounds, what Settings changes), so chezmoi doesn't own it: unmanaged keys, sound entries and layout options stay as they are, and a running app may rewrite the file, so a change shows from its next start. It runs after `herdr-app`, in the later phase. Both Omarchy and macOS profiles share `herdrCommonSettings` (`machines/profiles/shared.loadout.ts`); macOS adds `updates: "off"`, as Herdr advises for a Homebrew cask (brew updates it), while Linux leaves the app's own updater on, since the curl install has no other. Tracked under `~/.config/herdr-app`: this, two mods and their keys (below). The rest is the app's runtime state and built-ins. Layouts, `programs.json` and other mods of your own go in `loadouts/herdr/home/private_dot_config/herdr-app/` when there are some.

## The Omarchy theme

On Omarchy, Herdr follows the current Omarchy theme in light and dark (`herdr-omarchy-theme`); elsewhere it keeps its own, Paper and Graphite. Omarchy writes the current theme's colors to one Herdr theme, `~/.config/herdr-app/themes/omarchy.json`, on every theme change, but selects it only when it installs Herdr, for the mode it's in: the other mode stays on Herdr's default.

- **The selection:** the hook `~/.config/omarchy/hooks/theme-set.d/herdr-app` selects it after every theme change, so each mode is set the first time it's used. A theme picked by hand in Herdr's settings lasts until then.

## The omarchy layout

`herdr-omarchy-layout` (`loadouts/herdr/.loadout/herdr-omarchy-layout.ts`) installs Herdr's `omarchy` layout, its mods (the scratch terminal is one) and its keys on Omarchy and macOS, from [herdr-omarchy](https://github.com/josemiguelo/herdr-omarchy), a repo of its own: it clones it (bare, `~/Repos/gh/josemiguelo/herdr-omarchy`) and runs its installer from the default branch's worktree. Change the layout there, never in `~/.config/herdr-app`: the check says no to a mod that differs, and install puts the repo's back.

- **The first time:** Herdr has to be open, so the script can show the layout. A layout picked later stays (`ctrl-shift-l`; `cmd-shift-l` on macOS).
- **Updates:** new commits on GitHub show in `loadout machine outdated` as `herdr-omarchy`; picking it pulls them and installs. The layout file itself is copied only the first time, since Herdr writes its sizes to it: `npm run install-layout -- --layout` in the worktree replaces it.
- **The theme:** `omarchy` on Omarchy, Catppuccin Latte and Catppuccin elsewhere.

## The mods and their keys

Two mods are tracked, in `loadouts/herdr/home/private_dot_config/herdr-app/mods/`: `commands` and `attach` (below). The rest come with the `omarchy` layout.

- **The keys:** `herdr-keys` (`loadouts/herdr/.loadout/herdr-keys.ts`) adds the chords a machine names to keys.json's `global` section, `herdrKeys({ global: { "ctrl-cmd-a": "mod.open:attach" } })`, and keeps every other chord: a keys.json with any edit stops getting Herdr's new default shortcuts. It refuses to make the file (one holding only these chords would replace all the defaults): Herdr writes it on first start. macOS binds `ctrl-cmd-a` and `ctrl-cmd-p`; Omarchy `ctrl-shift-a` and `ctrl-shift-m`, free in Herdr's Linux keys, Omarchy's keys.json and Hyprland's binds. `omarchy-refresh-herdr-app` (Omarchy's Herdr installer, and a migration now and then) replaces keys.json with Omarchy's: `herdr-keys`' check then reports the chords missing, and `loadout script run herdr-keys` adds them back.
- **The look:** while the `omarchy` layout shows, both are drawn like that layout's tiles, square with a border in the theme's accent; with any other layout they have Herdr's own frame. They draw it themselves in both cases (`"frame": "none"` in their `mod.json`).

## My commands

The `commands` mod uses `herdr-commands` to read `~/.config/command-palette/commands` and the optional `commands.local` beside it. Open "My commands" from Herdr's palette or press `ctrl-cmd-p` on macOS or `ctrl-shift-m` on Omarchy (the profiles' `herdrKeys`). One filtered list of the registry's names and descriptions, read fresh each time it opens, so an edit shows at once. The selected command prompts for input based on its registry entry: one titled question each for a line that lists them (every answer needed), its steps for a `steps` line (below), one line of arguments otherwise (enter alone: none), nothing for `no-args`; esc goes back, or closes. It then runs `zsh -ic "<command> <arguments>"` in a new tab of the current space (or a new space when no space is open), in the focused terminal's folder (or home). The tab ends when the command succeeds (closing its space too if it was the only tab); when it fails it says `exited <status>` and waits for a key. A tab of that name already there gets a number after it.

**Steps** use JSON in the fifth field when the fourth field is `steps`. The `#command-registry` module (`loadouts/herdr/.loadout/lib/registry.ts`) checks the object `{"prompts": […], "args": […]}` for `herdr-commands`.

- A prompt is typed (`{"id": "name", "ask": "Session name"}`) or picked (`{"id": "agent", "choose": "Agent", "from": ["agy", "claude", "codex"]}`).
- `"skipIf": ["--agent-of", "$name"]` runs the command itself with those arguments, no shell: exit 0 skips the prompt, 1 asks it, anything else is shown as an error and the dialog stays on the step before. The command has to be one program's name.
- `args` is what the command gets, in order: a literal word, `"$name"` (an answer, one quoted word) or `{"flag": "-a", "value": "$agent"}`, left out when that prompt was skipped.
- A malformed line is an error naming its file and line.

"New dotfiles change" and "New T2 change" share one such spec (`$hqSteps` in `commands.tmpl`): **Session name**, then **Agent**. A new session's agent is always picked: nothing starts highlighted and enter does nothing until up or down highlights one; a click picks at once. A session there already is skips it and opens with its active agent, which `<launcher> --agent-of <name>` prints (`#home-session`: exit 1 when there's no such session, 2 on an error). esc goes from Agent back to the name as typed, then to the list with its filter and selection. Another launcher built on `startHomeSession` is one more line with `{{ $hqSteps }}`. Run directly, a launcher still defaults to agy.

`herdr-commands list`, `herdr-commands probe --command <name> --steps <json> --step <index> --answers <json>` (whether a prompt is skipped) and `herdr-commands run (--space <id> | --new-space) --folder <dir> --name <name> --command <line> (--args <text> | --answer <text>... | --steps <json> --answers <json>)` hold the logic (the parsing, the quoting, the tab's script); the mod is only the dialog. The tab's script waits for the tab's id before it runs, so a success can close its own tab. Set `COMMAND_PALETTE_COMMANDS` to use another registry. The default respects `XDG_CONFIG_HOME`.

## The attach picker

Open the `attach` mod from the palette ("Attach: spaces, worktrees, folders") or press `ctrl-cmd-a` on macOS or `ctrl-shift-a` on Omarchy (the profiles' `herdrKeys`). One filtered list in four sections: the open spaces (the shown one marked), bench's saved sessions whose space isn't open, the worktrees of the focused terminal's repo that have no space, and zoxide's folders (score 2 or more) that no space or worktree already is. Type to filter (every word must match the name or path), up/down to move, `ctrl-j`/`ctrl-k` to jump a section, enter to open, esc to close.

The mod is only the dialog. `herdr-attach list [--cwd <dir>]` makes the entries as JSON and `herdr-attach open (space|session|worktree|dir) <value>` does what picking one means: shows a space, or runs `bench session open`, which shows the entry's space or makes it: a session by its home and topic, a worktree with its repo's `.bench.toml` layout, a folder by its name. `BENCH_BIN` names another bench. Without bench there are no sessions, and only spaces open. Worktree spaces are labelled `<project> <worktree>`, and a folder counts as open when a space is in it, whatever it's called.

## loadout-hq sessions

`start-dotfiles-change` (`#home-session`) opens a Herdr space named after the session. Its `agent` tab runs the session's agent (agy, or `-a claude` or `-a codex`) in the loadout-hq session worktree. Run the command again with the same name to show the space. `-p` sends a prompt through `hc send` while the agent runs in that tab. The command refuses a space of the same name in another folder. `--list` shows open sessions and `--drop` refuses to drop them.

`herdr-open tab --space <label> --name <tab> --folder <dir> [--command <command>] [--select]` adds a tab to a space: the user's window on a feature worktree (`docs/worktrees.md` in loadout-hq). Its terminal gets the label `herdr-open.worktree=<dir>`, which is how the `omarchy` layout's switcher knows it: a tab opened by hand has none and isn't in it. It refuses a taken name. Finishing a session closes the space with `herdr-open close --label <session>`.

## Opening a worktree

The shell's `workmux()` sends `add` and `open` to `workmux-run`, which shows the worktree as a space through `herdr-open worktree`.

- `workmux add <branch> …` runs `workmux add --headless --json` for the worktree, file operations and hooks. Herdr creates and shows the space. `-a/--agent <command>` sets the command that replaces `<agent>` in the layout. `-b/--background` opens the space without selecting it. Pass `--headless` to create just the worktree.
- `workmux open <name> [--config <file>] [-b]` gets the folder from `workmux path <name>` and shows its space, creating it if needed. Extra flags and a second name are errors.
- The default layout is `~/.config/herdr-open/layout.yaml` (`$XDG_CONFIG_HOME/herdr-open/layout.yaml` when set). A worktree's `.workmux.yaml` supplies its layout when present, and `--config <file>` selects a layout explicitly. A layout's `<agent>` uses `--agent`, the selected layout's `agent`, or the default layout's `agent`, in that order. A layout that needs an agent and finds none is an error.

## Removing a worktree

The shell's `workmux()` sends `remove`, `rm` and `merge` to `workmux-run`. It lists the project's worktrees before running workmux and closes each removed worktree's space with `herdr-open close --label "<project> <worktree>" --if-open`. The label identifies the space after its folder is gone. A worktree kept by `merge_keep` keeps its space. `--if-open` lets the command succeed when the space or Herdr's window is already closed. Calling workmux directly only changes the worktrees.

## Tests

`tests/herdr-open.test.ts` (`herdr-open` and `#herdr`'s `tabsFor`, with a fake `herdr-app`), `tests/herdr-agent-status.test.ts` (on a pty of its own) and `tests/herdr-agent-context.test.ts` (`herdr-agent-context` across all four harnesses, Herdr gating and Claude chunking): `loadout bun test tests/herdr-open.test.ts tests/herdr-agent-status.test.ts tests/herdr-agent-context.test.ts`; `tests/command-registry.test.ts` (`#command-registry`: the registry, `steps` and their errors, and that `commands.tmpl` offers the agents `#home-session` runs) `tests/bench-session-open.test.ts` (what they run) and `tests/herdr-commands.test.ts` (`list`, `probe`, `run` and the tab's script); `tests/test-herdr-settings.sh`, `tests/test-herdr-keys.sh`, `tests/test-herdr-core-skill.sh`, `tests/test-herdr-agent-hooks.sh`, `tests/test-herdr-omarchy-layout.sh` and `tests/test-herdr-omarchy-theme.sh` cover the scripts of those names.

Herdr's `programs.json` adds Antigravity (HQ), Claude (HQ) and Codex (HQ)
to the `+` menu: `bench agent swap <agent>`, in the space of a bench session.
The palette's New dotfiles change and New T2 change run `bench-session-open
<home> <topic> [--agent <agent>]` (`loadouts/bench/.loadout/bin/`), which opens
the home's bench session; its `--probe` skips the agent prompt when the session
exists. In a registered HQ worktree, `hq-agent <agy|claude|codex>` starts that
agent with the session's permissions. `start-dotfiles-change --swap
<agent>` does the same; `--fresh` starts a new conversation and `--no-handoff`
skips the private handoff prompt.
