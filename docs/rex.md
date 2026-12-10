# Rex

[Rex](https://www.superlogical.com/rex) is a second terminal and multiplexer beside kitty and tmux, which stay as they are. On macOS it's Superlogical's app, a beta downloaded by hand. On Omarchy it's Superlogical's Linux server (the official Linux build is server only) with [rex-rune](https://github.com/shuv1337/rex-rune), an unofficial, young Linux client, as the app; loadout installs both. rex-rune is a stopgap until Superlogical's own Linux client comes out (it has one, not public yet): then that replaces it, and rex-rune's repo, package and the Linux key differences go.

## Setting up a Mac

By hand, since no installer covers them:

1. Download the app, move it to `/Applications` and open it once: that installs its server.
2. In its settings, turn on **Remote Control** (General). Without it nothing switches the session on screen from outside the app: `workmux open`, "Open Project…" and `start-dotfiles-change` make the session and say which to switch to. It lets any program that reaches the server drive the app.
3. Use server **0.1.0-preview.25 or newer** (Settings, Server). On an older one (API 11 was tried) `workmux remove` from inside a session closes it and leaves the worktree and branch. Restarting the server ends every program in its sessions.

Then `loadout script run rex-terminfo` runs `rex terminfo setup`: the `xterm-rex` terminfo entry in `~/.terminfo`, an ssh guard in `~/.config/rex/ssh_config` (Rex rewrites it), and an `Include` of it at the top of `~/.ssh/config`. `rex terminfo remove` undoes the ssh part. Run it again after a server update, which can leave the guard out of date (the script's check says so).

`rex` is on `PATH` only inside Rex's terminals and what they start.

Claude's Rex skill (how to drive `rex`) and its session-start hook (which Rex session and terminal it's in) come from `rex skill setup`, on either system; no script runs it.

## Setting up Omarchy

The Omarchy profile has it, in the later phase:

- `rex-arch-repos`: Superlogical's `[rex]` (the preview channel, until a stable release exists) and rex-rune's `[rex-linux]`, each signed and in its own file in `/etc/pacman.d` (`rex.conf`, `rex-rune.conf`, the same file Rex's own install script writes), included from `/etc/pacman.conf`. `omarchy refresh pacman` and `omarchy channel set` rewrite `pacman.conf` without the Includes; `~/.config/omarchy/hooks/pre-refresh-pacman.d/rex` puts them back (it runs the command `rex-pacman-hook`). A repo already configured is left alone, so moving `rex.conf` to the snapshot channel sticks.
- `rex` (the server and CLI, `/usr/bin/rex`, always on `PATH`) and `rex-rune` (`rex-rune-bin`), which `omarchy update` upgrades from then on. rex-rune's own "Update now" (`/usr/lib/rex-rune/rex-rune-update`, behind a polkit prompt) installs a newer signed `rex-rune-bin` from its site with `pacman -U`, outside `omarchy update`: safe, but optional; `omarchy update` is the way. The Rex package brings the `xterm-rex` terminfo and an ssh guard (`/etc/ssh/ssh_config.d/50-rex.conf`), so `rex-terminfo` stays macOS's.
- `rex-server`: `rex server install`, this account's server, started by a systemd user socket on the first connection, with lingering so it runs while logged out (`journalctl --user -u rex`).

Then, by hand, in rex-rune (the app launcher's "Rex Rune"; Super+Enter stays kitty):

1. Settings, Remote Hosts: turn on **Remote control** for this host. It's off by default, per host, and turns off again when the host's endpoint changes. Without it the session isn't switched from outside, as on macOS.
2. Settings, Interface: one of rex-rune's own themes, with **Match system appearance** on, which follows light and dark. A theme file made from Omarchy's (its Ghostty one) doesn't: it's a single palette.

Hyprland gives rex-rune (`dev.shuv.rex-rune`) Omarchy's `terminal` tag (`hypr-config/looknfeel.lua`): the terminals' opacity and their copy and paste keys.

## Connecting from macOS

The Mac app reaches Omarchy's server over SSH, as Rex recommends, with nothing listening but sshd. On Omarchy everything is in place: `omarchySshd` lets in the Mac's GitHub key (by its title, the machine's name), lingering keeps the server up while logged out, and `/usr/bin/rex` is on an SSH login's `PATH`. Only on the same network, with Omarchy awake.

1. On macOS, `ssh josemiguel@<address> true` once, to trust Omarchy's host key (Rex can't answer that question). `<address>` is Omarchy's IPv4 address (`ip -4 -br addr`); reserve it in the router, since DHCP can change it. Not `t2-macbook-omarchy.local`: it also resolves to an IPv6 address, and the firewall opens 22 to private IPv4 ranges only.
2. In the app, Settings, Remote Hosts: add `ssh://josemiguel@<address>`. A host added with `rex hosts add` was stored (`rex hosts list` showed it) but never appeared there, on a 0.1.0-snapshot.2199 app.
3. Its sessions are then in `cmd+k`, under the host. `rex client ls` on Omarchy shows the Mac connected.

The keymap is probably the server's (as rex-rune's docs say for it; untested in the Mac app): in Omarchy's sessions `keys.lua` picks Omarchy's keys, by the server's system. workmux and `start-dotfiles-change` on macOS see only macOS's server.

## Config

`~/.config/rex/` (`loadouts/rex/home/`): `init.lua`, `keys.lua`, `project.lua` and `palette.lua`. The server reads them: after a change, `rex config reload`. `rex config check <path>` validates a worktree's `init.lua` before it's applied. A shortcut set in the app wins over the files. rex-rune sends its own keys to the server's keymap, so `init.lua`'s bindings and actions work there too, above its defaults.

Rex keeps its own keys (tmux's aren't mirrored). The Mac app: `cmd+p` goes to anything, `cmd+k` switches session, `cmd+shift+p` is the command palette, `cmd+shift+c` enters copy mode (vim keys), `cmd+option+[` goes back to the previous pane. rex-rune puts its keys on Ctrl+Shift: `ctrl+k` switches session, `ctrl+shift+p` is the palette (commands, sessions and tabs), `ctrl+shift+x` enters copy mode; "Previous focus" is in the palette. Added here (`keys.lua` has the ones that differ, picked by `uname`: rex-rune reads `cmd` as Super, which Hyprland keeps, Super+Ctrl+A being Omarchy's Audio panel):

| macOS | Linux | What |
|---|---|---|
| `ctrl+h/j/k/l` | `ctrl+h/j/l` | Move between Neovim's splits and Rex's panes (Neovim's side: `features/tmux.lua`). Not `ctrl+k` on Linux: it stays rex-rune's session switcher, and doesn't reach Neovim |
| `ctrl+t` | `ctrl+t` | The tab's floating scratch terminal |
| `ctrl+cmd+l` | `ctrl+shift+l` | "Last Tab": back to the tab focused before this one, across sessions, and again to return (tmux's last-window). The server's focus history moves, then the app is told to jump itself (`rex.client.queue`): the Mac app doesn't follow a focus change an action makes (preview.36). Navigate Back needs a Navigate Forward to undo it; this doesn't |
| `ctrl+cmd+a` | `ctrl+shift+a` | "Open Project…": a worktree or a zoxide directory as its own session (`rex-open`); a tmuxinator layout for it becomes tabs (only root and each window's command are read) |

In the command palette: "Workmux Dashboard", and each line of the command palette's registry (`commands` and `commands.local`), run in a floating terminal over the tab (a fifth field, `Question|Question`, makes Rex ask each on its own, in an input with that title, and pass the answers as the arguments). A registry change needs `rex config reload`.

`ctrl+h/j/k/l` and `ctrl+t` don't reach shells and other programs in Rex (Neovim and fzf still get `ctrl+h/j/k/l`).

## workmux and the shell

workmux drives Rex through its own backend (experimental, workmux 0.1.283 or newer), reading the same `.workmux.yaml` files. One rule, in `workmux.plugin.zsh` (`WORKMUX_BACKEND`), `workmux-run`, `workmux-dashboard` and `#home-session`: in a Rex terminal that isn't running tmux, Rex; anywhere else, tmux. tmux's config sets its own backend, so a server started from Rex doesn't pass Rex on. kitty started from a Rex terminal would still be taken for Rex.

- Each multiplexer sees only its own sessions and agents. Don't open in one a worktree whose agent runs in the other: that starts a second one on the same files.
- `#home-session` (`loadouts/claude/.loadout/lib/home-session.ts`), the mechanics behind `start-dotfiles-change` (loadout-hq) and `start-t2-change` (omarchy-t2-hq), tells the session's claude its name and multiplexer under its launcher's prefix (`LOADOUT_HQ_SESSION` and `LOADOUT_HQ_MUX`; `T2_HQ_SESSION` and `T2_HQ_MUX`) and keeps a Rex session's id in `~/.local/state/<home>/<name>.rex-session`.
- A Rex terminal's shell publishes the same idle flag as a tmux pane, named by `$REX_BLOCK` (`.zshrc`).
- From a Rex terminal, `rex` looks for a block in that terminal's session only: name another session's with `-s`.
- On Linux, `workmux remove` and `merge` from inside the session they remove run in a session of their own (`setsid`, in `workmux.plugin.zsh`): when the Rex session closes, the Linux server kills the terminal's foreground process group, which would end workmux after its pre-remove hooks and leave the worktree and branch (preview.26; macOS's server spares it). Still on the terminal, so their questions are answered there. `Ctrl-C`, `Ctrl-\` and `Ctrl-Z` are ignored meanwhile: they'd stop only the `setsid` waiting for workmux and give the prompt back with workmux still reading the terminal.

## What rex-rune lacks

It's "a focused compatibility client, not full Rex parity" (0.15.0, server API 0 to 27 against preview.26's 29). Missing, against the Mac app: native multi-window, moving a pane to a new tab (`pane.move_to_new_tab`, rex-rune#44: no server operation for it), the Mac's go-to-anything (its palette searches commands, sessions and the current session's tabs), and the Mac's system actions (Quick Look, permissions, its updater). Remote control runs only view actions: `session.select`, which is all these scripts use, `client.tab.goto/next/previous`, `pane.focus`, `pane.zoom`, `pane.scroll`, `client.sidebar.toggle`, and `client.tab.mute`.

After rex-rune quits, the server keeps its connection as lost for about a minute and a half; `rex do` without `-C <label>` refuses meanwhile ("client target default is ambiguous"), so a switch from Open Project or `start-dotfiles-change` fails with the message to switch by hand.

## Not covered

sidekick.nvim still runs its CLI in tmux, so tmux has to stay installed for it, and Rex shows no status for that agent. Rex has no status line.
