import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const gh = program("gh", { description: "GitHub CLI", installWith: [brewInstaller] });
