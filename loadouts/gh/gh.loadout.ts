import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const gh = program("gh", { description: "GitHub CLI", installWith: [brewInstaller] });
