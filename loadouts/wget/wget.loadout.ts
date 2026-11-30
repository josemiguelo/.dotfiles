import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const wget = program("wget", { installWith: [brewInstaller] });
