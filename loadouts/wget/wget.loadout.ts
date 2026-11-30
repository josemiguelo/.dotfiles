import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const wget = program("wget", { installWith: [brewInstaller] });
