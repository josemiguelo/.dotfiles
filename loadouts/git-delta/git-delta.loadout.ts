import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const gitDelta = program("git-delta", { installWith: [brewInstaller, omarchyInstaller] });
