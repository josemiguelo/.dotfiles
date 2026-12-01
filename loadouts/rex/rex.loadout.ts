// Rex: the terminal and multiplexer beside kitty and tmux. On macOS the app is
// a beta downloaded by hand, so nothing installs it and loadout only sets up its
// terminfo. On Omarchy the server comes from Superlogical's pacman repo and the
// client is rex-rune, unofficial, from its own; the Rex package brings its
// terminfo and ssh guard itself. Its config is in home/ (~/.config/rex/init.lua);
// docs/rex.md.
import { program, script } from "loadout";
import { omarchyInstaller } from "#installers/omarchy";

export const rexTerminfo = script("rex-terminfo", {
  description: "Rex's terminal type and its ssh guard",
  module: () => import("./.loadout/terminfo.ts"),
  canWait: "Rex is installed by hand, and nothing else needs it",
});

// [rex] and [rex-linux], signed, each a file in /etc/pacman.d; home/'s
// pre-refresh-pacman hook keeps them across `omarchy refresh pacman`.
export const rexArchRepos = program("rex-arch-repos", {
  description: "the signed pacman repos of Rex's server and of rex-rune",
  installWith: [omarchyInstaller({ module: () => import("./.loadout/arch-repos.ts"), needsSudo: true })],
  canWait: "Rex is on trial beside kitty and tmux, and nothing else needs it",
});

// The server and the rex CLI, one binary (/usr/bin/rex).
export const rex = program("rex", {
  description: "Rex's server and CLI",
  dependsOn: [rexArchRepos],
  installWith: [omarchyInstaller],
  canWait: "Rex is on trial beside kitty and tmux, and nothing else needs it",
});

// The unofficial Linux client (github.com/shuv1337/rex-rune), until
// Superlogical's own comes out: then that replaces it (docs/rex.md).
export const rexRune = program("rex-rune", {
  description: "rex-rune, an unofficial Linux client for Rex",
  dependsOn: [rexArchRepos],
  installWith: [omarchyInstaller({ packageName: "rex-rune-bin" })],
  canWait: "Rex is on trial beside kitty and tmux, and nothing else needs it",
});

// This account's own server, as the Mac app's: a systemd user socket that
// starts it on the first connection, and lingering, so it runs while logged out
// (the Mac app's connection needs it). Where lingering is refused, install still
// enables the socket, and the check keeps failing until an admin allows it.
export const rexServer = script("rex-server", {
  description: "Rex's server for this account, started by its socket",
  runCommand: "rex server install",
  checkCommand:
    'systemctl --user is-enabled --quiet rex.socket && [ "$(loginctl show-user "$USER" -p Linger --value)" = yes ]',
  runAfter: [rex],
  canWait: "Rex is on trial beside kitty and tmux, and nothing else needs it",
});
