import { brewInstaller, omarchyInstaller, program } from "loadout";

export const treeSitterCli = program("tree-sitter-cli", { installWith: [brewInstaller, omarchyInstaller] });
