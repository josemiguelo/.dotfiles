import { brewInstaller, program } from "loadout";

export const jiraCli = program("jira-cli", { description: "Jira CLI", installWith: [brewInstaller] });
