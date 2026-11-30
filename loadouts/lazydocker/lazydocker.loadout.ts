import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const lazydocker = program("lazydocker", { installWith: [brewInstaller, omarchyInstaller] });
