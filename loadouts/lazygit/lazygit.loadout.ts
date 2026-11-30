import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const lazygit = program("lazygit", { installWith: [brewInstaller, omarchyInstaller] });
