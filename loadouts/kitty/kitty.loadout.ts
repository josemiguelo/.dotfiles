// kitty: the terminal, the font its kitty.conf names, and (on Omarchy) kitty
// as the terminal everything opens.
import { program, script } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

// macOS: the cask, the same signed .dmg from kitty's GitHub releases.
export const kitty = program("kitty", { description: "kitty terminal emulator", installWith: [omarchyInstaller, brewCaskInstaller] });

// The family kitty.conf names (FiraCode Nerd Font Mono) on Linux.
export const ttfFiracodeNerd = program("ttf-firacode-nerd", { description: "FiraCode Nerd Font", installWith: [omarchyInstaller] });

export const omarchyDefaultTerminal = script("omarchy-default-terminal", {
  description: "kitty as omarchy's default terminal",
  module: () => import("./.loadout/default-terminal.ts"),
  runAfter: [kitty],
});
