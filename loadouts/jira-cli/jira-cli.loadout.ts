import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const jiraCli = program("jira-cli", { description: "Jira CLI", installWith: [brewInstaller] });
