// stremio: the media center, from Flathub.
import { flatpakInstaller, program } from "loadout";

export const stremio = program("stremio", {
  description: "Stremio media center",
  canWait: "a big Flathub download; nothing else needs it",
  installWith: [flatpakInstaller({ packageName: "com.stremio.Stremio" })],
});
