import { program } from "loadout";
import { brewCaskInstaller } from "#installers/brew";

export const lunar = program("lunar", { description: "Lunar -- external display brightness/contrast control", installWith: [brewCaskInstaller] });
