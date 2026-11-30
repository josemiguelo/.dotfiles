import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const ripgrep = program("ripgrep", { installWith: [brewInstaller, omarchyInstaller] });
