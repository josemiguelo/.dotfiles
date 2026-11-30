import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const tryProgram = program("try", { description: "ephemeral workspace manager", installWith: [brewInstaller] });
