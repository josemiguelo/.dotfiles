import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const yq = program("yq", { installWith: [brewInstaller] });
