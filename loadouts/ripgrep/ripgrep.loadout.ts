import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const ripgrep = program("ripgrep", { installWith: [brewInstaller, omarchyInstaller] });
