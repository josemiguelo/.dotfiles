import { program } from "loadout";
import { omarchyInstaller } from "#installers/omarchy";

export const vlc = program("vlc", { description: "VLC media player", installWith: [omarchyInstaller] });
