import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const bat = program("bat", { installWith: [brewInstaller, omarchyInstaller] });
