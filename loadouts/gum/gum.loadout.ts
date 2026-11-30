import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

// charmbracelet's gum (the dotfiles' gclone and workmux wrappers use it); an
// Omarchy base package.
export const gum = program("gum", { installWith: [brewInstaller, omarchyInstaller] });
