import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const vim = program("vim", { installWith: [brewInstaller] });
