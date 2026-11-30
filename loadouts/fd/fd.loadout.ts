import { brewInstaller, omarchyInstaller, program } from "loadout";

export const fd = program("fd", { installWith: [brewInstaller, omarchyInstaller] });
