import { brewInstaller, omarchyInstaller, program } from "loadout";

export const lazygit = program("lazygit", { installWith: [brewInstaller, omarchyInstaller] });
