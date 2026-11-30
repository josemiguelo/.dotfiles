import { brewCaskInstaller, program } from "loadout";

export const meetingbar = program("meetingbar", { description: "MeetingBar -- calendar meetings in the menu bar", installWith: [brewCaskInstaller] });
