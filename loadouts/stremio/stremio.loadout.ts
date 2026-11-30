// stremio: the media center, from Flathub.
import { program } from "loadout";
import { flatpakInstaller } from "#installers/flatpak";

export const stremio = program("stremio", {
  description: "Stremio media center",
  canWait: "a big Flathub download; nothing else needs it",
  installWith: [flatpakInstaller({ packageName: "com.stremio.Stremio" })],
});
