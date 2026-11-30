import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const tree = program("tree", { installWith: [brewInstaller] });
