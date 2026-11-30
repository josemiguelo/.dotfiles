import { brewInstaller, omarchyInstaller, program } from "loadout";

export const eza = program("eza", { installWith: [brewInstaller, omarchyInstaller] });
