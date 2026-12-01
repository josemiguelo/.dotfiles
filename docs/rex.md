# Rex

[Rex](https://www.superlogical.com/rex) is a second terminal and multiplexer on macOS, beside kitty and tmux, which stay as they are. It's a beta: the app is downloaded by hand, and only the macOS profile sets anything up (`script.rex-terminfo`). Linux hasn't been tried.

## Setting up a Mac

By hand, since no installer covers them:

1. Download the app, move it to `/Applications` and open it once: that installs its server.
2. In its settings, turn on **Remote Control** (General). Without it nothing switches the session on screen from outside the app: `workmux open`, "Open Project…" and `start-dotfiles-change` make the session and say which to switch to. It lets any program that reaches the server drive the app.
3. Use server **0.1.0-preview.25 or newer** (Settings, Server). On an older one (API 11 was tried) `workmux remove` from inside a session closes it and leaves the worktree and branch. Restarting the server ends every program in its sessions.

Then `loadout script run rex-terminfo` runs `rex terminfo setup`: the `xterm-rex` terminfo entry in `~/.terminfo`, an ssh guard in `~/.config/rex/ssh_config` (Rex rewrites it), and an `Include` of it at the top of `~/.ssh/config`. `rex terminfo remove` undoes the ssh part. Run it again after a server update, which can leave the guard out of date (the script's check says so).

Claude's Rex skill (how to drive `rex`) and its session-start hook (which Rex session and terminal it's in) come from `rex skill setup`; no script runs it.

`rex` is on `PATH` only inside Rex's terminals and what they start.

## Config

`~/.config/rex/` (`loadouts/rex/home/`): `init.lua`, `project.lua` and `palette.lua`. The server reads them: after a change, `rex config reload`. `rex config check <path>` validates a worktree's `init.lua` before it's applied. A shortcut set in the app wins over the files.

Rex keeps its own keys (tmux's aren't mirrored): `cmd+p` goes to anything, `cmd+k` switches session, `cmd+shift+p` is the command palette, `cmd+shift+c` enters copy mode (vim keys), `cmd+option+[` goes back to the previous pane. Added here:

| Key | What |
|---|---|
| `ctrl+h/j/k/l` | Move between Neovim's splits and Rex's panes (Neovim's side: `features/tmux.lua`) |
| `ctrl+t` | The tab's floating scratch terminal |
| `ctrl+cmd+a` | "Open Project…": a worktree or a zoxide directory as its own session (`rex-open`); a tmuxinator layout for it becomes tabs (only root and each window's command are read) |

In the command palette: "Workmux Dashboard", and each line of the command palette's registry (`commands` and `commands.local`), run in a floating terminal over the tab. A registry change needs `rex config reload`.

`ctrl+h/j/k/l` and `ctrl+t` don't reach shells and other programs in Rex (Neovim and fzf still get `ctrl+h/j/k/l`).

## workmux and the shell

workmux drives Rex through its own backend (experimental, workmux 0.1.283 or newer), reading the same `.workmux.yaml` files. One rule, in `workmux.plugin.zsh`, `workmux-dashboard` and `start-dotfiles-change`: in a Rex terminal that isn't running tmux, Rex; anywhere else, tmux. tmux's config sets its own backend, so a server started from Rex doesn't pass Rex on. kitty started from a Rex terminal would still be taken for Rex.

- Each multiplexer sees only its own sessions and agents. Don't open in one a worktree whose agent runs in the other: that starts a second one on the same files.
- `start-dotfiles-change` keeps a Rex session's id in its folder (`.claude/rex-session`), which is how the session's AGENTS.md knows which multiplexer it's in.
- A Rex terminal's shell publishes the same idle flag as a tmux pane, named by `$REX_BLOCK` (`.zshrc`).
- From a Rex terminal, `rex` looks for a block in that terminal's session only: name another session's with `-s`.

## Not covered

sidekick.nvim still runs its CLI in tmux, so tmux has to stay installed for it, and Rex shows no status for that agent. Rex has no status line.
