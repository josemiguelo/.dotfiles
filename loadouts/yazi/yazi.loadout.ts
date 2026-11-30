import { brewInstaller, omarchyInstaller, program } from "loadout";

export const yazi = program("yazi", { installWith: [brewInstaller, omarchyInstaller] });
