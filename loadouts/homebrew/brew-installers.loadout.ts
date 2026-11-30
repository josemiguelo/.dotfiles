// Homebrew's installers. Imports no program, so any manifest can import it:
// that setup-brew comes first is said in homebrew.loadout.ts. `brew upgrade`
// upgrades everything, and installers spelling it the same upgrade once.
import { installer, runFile } from "loadout";

// `brew outdated --verbose` lines as "<package> <candidate>".
const brewRows = `awk '{n=$1; sub(/.*\\//, "", n); v=$NF; gsub(/[()]/, "", v); print n, v}'`;

/**
 * Homebrew formulae or casks. With a `tap` param, from a third-party tap:
 * tapped and trusted (trust is per user), then installed by its full path,
 * while the package name stays the bare one `brew list` reports.
 * HOMEBREW_NO_ASK: a converge runs unattended.
 */
function homebrew<const P extends "tap" = never>(name: string, { cask = false, params = [] as readonly P[] } = {}) {
  const flag = cask ? " --cask" : "";
  const tapped = runFile(".loadout/brew-taps.ts", "install", "{tap}", "{tap}/{packageName}", ...(cask ? ["--cask"] : []));
  return installer<P>(name, {
    neededBinary: "brew",
    installerParams: params,
    installCommand: params.length ? tapped : `HOMEBREW_NO_ASK=1 brew install${flag} {packageName}`,
    checkCommand: `brew list${flag} --versions {packageName}`,
    listOutdatedCommand: `HOMEBREW_NO_AUTO_UPDATE=1 brew outdated${flag} --verbose | ${brewRows}`,
    upgradeCommand: `brew upgrade${flag}`,
  });
}

export const brewInstaller = homebrew("brew");
export const brewCaskInstaller = homebrew("brew-cask", { cask: true });

// A program names its tap: brewTap({ tap: "hashicorp/tap" }).
export const brewTap = homebrew("brew-tap", { params: ["tap"] });
export const brewTapCask = homebrew("brew-tap-cask", { cask: true, params: ["tap"] });
