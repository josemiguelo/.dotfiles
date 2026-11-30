import { program } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const vlc = program("vlc", { description: "VLC media player", installWith: [omarchyInstaller] });
