import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

// Gum prompts in gclone.
// Omarchy includes it as a base package.
export const gum = program("gum", { installWith: [brewInstaller, omarchyInstaller] });
