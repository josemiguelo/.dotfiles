import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

// charmbracelet's gum (the dotfiles' gclone and workmux wrappers use it); an
// Omarchy base package.
export const gum = program("gum", { installWith: [brewInstaller, omarchyInstaller] });
