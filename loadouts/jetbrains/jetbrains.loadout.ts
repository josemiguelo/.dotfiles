// JetBrains: the Toolbox app (it installs into ~/.local/share/JetBrains) and
// its launchers on PATH. IdeaVim's config is home/dot_ideavimrc.
import { custom, program, script } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";

export const jetbrainsToolbox = program("jetbrains-toolbox", {
  description: "JetBrains Toolbox",
  canWait: "an app download; nothing in setup needs it",
  installWith: [
    // Linux: per-user install from JetBrains' release feed (the script says
    // why not the ublue-os cask). Version = the build.txt Toolbox ships.
    custom("linux", { module: () => import("./.loadout/install-toolbox.ts"), versionRegex: /([0-9]+\.[0-9][0-9.]*)/ }),
    brewCaskInstaller({ keepUnused: "for macOS; no Mac installs it yet" }),
  ],
});

export const linkJetbrainsLaunchersLinux = script("link-jetbrains-launchers-linux", {
  description: "symlink JetBrains Toolbox launcher scripts into ~/.local/bin",
  canWait: "runs after the Toolbox, which can wait",
  module: () => import("./.loadout/link-launchers.ts"),
  runAfter: [jetbrainsToolbox],
});
