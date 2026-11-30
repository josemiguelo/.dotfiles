import { brewInstaller, program } from "loadout";

export const tryProgram = program("try", { description: "ephemeral workspace manager", installWith: [brewInstaller] });
