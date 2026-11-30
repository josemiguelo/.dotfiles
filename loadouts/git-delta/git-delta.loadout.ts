import { brewInstaller, omarchyInstaller, program } from "loadout";

export const gitDelta = program("git-delta", { installWith: [brewInstaller, omarchyInstaller] });
