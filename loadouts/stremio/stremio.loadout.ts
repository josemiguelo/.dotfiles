// stremio: the media center, from Flathub.
import { program } from "loadout";
import { flatpakInstaller } from "../flatpak/flatpak-installers.loadout.ts";

export const stremio = program("stremio", {
  description: "Stremio media center",
  canWait: "a big Flathub download; nothing else needs it",
  installWith: [flatpakInstaller({ packageName: "com.stremio.Stremio" })],
});
