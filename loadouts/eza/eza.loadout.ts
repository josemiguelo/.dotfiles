import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const eza = program("eza", { installWith: [brewInstaller, omarchyInstaller] });
