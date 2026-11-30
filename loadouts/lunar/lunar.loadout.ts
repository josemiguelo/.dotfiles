import { program } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";

export const lunar = program("lunar", { description: "Lunar -- external display brightness/contrast control", installWith: [brewCaskInstaller] });
