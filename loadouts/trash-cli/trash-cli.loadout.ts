import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const trashCli = program("trash-cli", { installWith: [brewInstaller] });
