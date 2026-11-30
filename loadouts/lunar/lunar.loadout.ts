import { brewCaskInstaller, program } from "loadout";

export const lunar = program("lunar", { description: "Lunar -- external display brightness/contrast control", installWith: [brewCaskInstaller] });
