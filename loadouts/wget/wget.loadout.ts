import { brewInstaller, program } from "loadout";

export const wget = program("wget", { installWith: [brewInstaller] });
