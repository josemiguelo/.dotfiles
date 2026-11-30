import { brewInstaller, omarchyInstaller, program } from "loadout";

export const bat = program("bat", { installWith: [brewInstaller, omarchyInstaller] });
