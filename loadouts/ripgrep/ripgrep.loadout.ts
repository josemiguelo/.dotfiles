import { brewInstaller, omarchyInstaller, program } from "loadout";

export const ripgrep = program("ripgrep", { installWith: [brewInstaller, omarchyInstaller] });
