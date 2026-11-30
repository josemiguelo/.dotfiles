import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const jq = program("jq", { installWith: [brewInstaller] });
