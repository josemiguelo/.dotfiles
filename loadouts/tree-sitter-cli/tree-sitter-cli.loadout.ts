import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const treeSitterCli = program("tree-sitter-cli", { installWith: [brewInstaller, omarchyInstaller] });
