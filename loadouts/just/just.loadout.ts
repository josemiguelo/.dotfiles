import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const just = program("just", { installWith: [brewInstaller] });
