import { brewInstaller, program } from "loadout";

export const just = program("just", { installWith: [brewInstaller] });
