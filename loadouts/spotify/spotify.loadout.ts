// spotify: the music app. Its Omarchy launch flags are
// home/private_dot_config/spotify-flags.conf.
import { brewCaskInstaller, omarchyInstaller, program } from "loadout";

export const spotify = program("spotify", {
  description: "Spotify music streaming",
  installWith: [
    // Omarchy's own repo carries it.
    omarchyInstaller,
    brewCaskInstaller({ keepUnused: "for macOS; no Mac installs it yet" }),
  ],
});
