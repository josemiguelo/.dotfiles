import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const trashCli = program("trash-cli", { installWith: [brewInstaller] });
