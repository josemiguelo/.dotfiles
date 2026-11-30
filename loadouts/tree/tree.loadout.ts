import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const tree = program("tree", { installWith: [brewInstaller] });
