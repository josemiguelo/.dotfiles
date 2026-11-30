import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const vim = program("vim", { installWith: [brewInstaller] });
