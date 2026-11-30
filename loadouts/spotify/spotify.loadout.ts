// spotify: the music app. Its Omarchy launch flags are
// home/private_dot_config/spotify-flags.conf.
import { program } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const spotify = program("spotify", {
  description: "Spotify music streaming",
  installWith: [
    // Omarchy's own repo carries it.
    omarchyInstaller,
    brewCaskInstaller({ keepUnused: "for macOS; no Mac installs it yet" }),
  ],
});
