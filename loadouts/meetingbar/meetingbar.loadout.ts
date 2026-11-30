import { program } from "loadout";
import { brewCaskInstaller } from "#installers/brew";

export const meetingbar = program("meetingbar", { description: "MeetingBar -- calendar meetings in the menu bar", installWith: [brewCaskInstaller] });
