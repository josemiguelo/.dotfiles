import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const jiraCli = program("jira-cli", { description: "Jira CLI", installWith: [brewInstaller] });
