import { omarchyInstaller, program } from "loadout";

export const vlc = program("vlc", { description: "VLC media player", installWith: [omarchyInstaller] });
