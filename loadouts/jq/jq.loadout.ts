import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const jq = program("jq", { installWith: [brewInstaller] });
