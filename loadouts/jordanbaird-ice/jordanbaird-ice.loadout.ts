import { program } from "loadout";
import { brewCaskInstaller } from "#installers/brew";

export const jordanbairdIce = program("jordanbaird-ice", { description: "Ice -- menu bar icon organizer", installWith: [brewCaskInstaller] });
