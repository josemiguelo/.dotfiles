import { program } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";

export const meetingbar = program("meetingbar", { description: "MeetingBar -- calendar meetings in the menu bar", installWith: [brewCaskInstaller] });
