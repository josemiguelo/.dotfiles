import { program } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";

export const jordanbairdIce = program("jordanbaird-ice", { description: "Ice -- menu bar icon organizer", installWith: [brewCaskInstaller] });
