// The Omarchy installers: Arch packages, from its repository or the AUR.
// Imports no program, so any manifest can import it: that the package lists
// come first is said in omarchy-package-lists.loadout.ts.
import { installer } from "loadout";

// checkupdates' and yay's "<package> <installed> -> <candidate>" lines as "<package> <candidate>".
const arrowRows = `awk '$3 == "->" {print $1, $4}'`;

// `omarchy pkg add` is pacman -S --needed, then its own verification. The
// upgrade is `omarchy update -y`, not pacman -Syu, which Omarchy's pacman
// hook refuses; it runs the migrations too. Both run sudo from inside.
function omarchy(name: string, add: string, outdated: string) {
  return installer(name, {
    neededBinary: "omarchy",
    needsSudo: true,
    installCommand: `omarchy pkg ${add} {packageName}`,
    checkCommand: "pacman -Q {packageName}",
    listOutdatedCommand: `${outdated} | ${arrowRows}`,
    upgradeCommand: "omarchy update -y",
  });
}

// checkupdates, not `pacman -Qu`: it syncs a private copy of the databases,
// which nothing else refreshes between upgrades.
export const omarchyInstaller = omarchy("omarchy", "add", "checkupdates --nocolor");
// The AUR is community build recipes: trust a program before mapping it here.
export const omarchyAurInstaller = omarchy("omarchy-aur", "aur add", "yay -Qua 2>/dev/null");
