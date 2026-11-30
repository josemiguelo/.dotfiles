import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const tryProgram = program("try", { description: "ephemeral workspace manager", installWith: [brewInstaller] });
