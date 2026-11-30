import { brewInstaller, omarchyInstaller, program } from "loadout";

export const lazydocker = program("lazydocker", { installWith: [brewInstaller, omarchyInstaller] });
