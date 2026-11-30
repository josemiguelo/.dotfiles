import { brewInstaller, omarchyInstaller, program } from "loadout";

export const zoxide = program("zoxide", { installWith: [brewInstaller, omarchyInstaller] });
