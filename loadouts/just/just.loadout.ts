import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const just = program("just", { installWith: [brewInstaller] });
