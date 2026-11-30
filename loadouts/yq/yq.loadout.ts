import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const yq = program("yq", { installWith: [brewInstaller] });
