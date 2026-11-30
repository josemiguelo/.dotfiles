import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const yazi = program("yazi", { installWith: [brewInstaller, omarchyInstaller] });
