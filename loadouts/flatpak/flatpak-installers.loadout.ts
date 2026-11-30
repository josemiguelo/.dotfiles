// The Flatpak installer. Imports no program, so any manifest can import it:
// that flatpak and the Flathub remote come first is said in flatpak.loadout.ts.
import { installer } from "loadout";

// Flathub apps, for this user; the package is the application id. The
// outdated line says "Version:" so versionRegex reads it too.
export const flatpakInstaller = installer("flatpak", {
  neededBinary: "flatpak",
  installCommand: "flatpak --user install -y flathub {packageName}",
  checkCommand: "flatpak --user info {packageName}",
  versionRegex: /Version: ([0-9][0-9.]*)/,
  listOutdatedCommand: `flatpak --user remote-ls --updates --cached --columns=application,version flathub | awk '{print $1, "Version:", $2}'`,
  upgradeCommand: "flatpak --user update -y",
});
