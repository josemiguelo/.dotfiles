import { brewInstaller, program } from "loadout";

export const gh = program("gh", { description: "GitHub CLI", installWith: [brewInstaller] });
