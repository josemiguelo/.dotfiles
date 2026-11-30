import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const zoxide = program("zoxide", { installWith: [brewInstaller, omarchyInstaller] });
