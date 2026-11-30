// Homebrew: brew itself, and third-party taps. brew.ts, setup-brew.ts and
// brew-taps.ts are in .loadout/. The brew installers are brew-installers.loadout.ts.
import { custom, program, runFile } from "loadout";
import { brewCaskInstaller, brewInstaller, brewTap, brewTapCask } from "./brew-installers.loadout.ts";
import { git } from "#tool/git/git";
import { curl } from "#tool/curl/curl";
import { gcc } from "#tool/gcc/gcc";
import { procpsNg } from "#tool/procps-ng/procps-ng";

// Homebrew must exist and be writable by the login user before anything
// installs with brew. Homebrew is single-owner: a prefix installed by
// another account fails every `brew install`, so the Linux script reclaims
// it. PATH is not touched here: brew reaches interactive shells via the zsh
// plugin, and loadout's brew commands via `addsToPath`, which restates
// brew-prefix.sh's prefix (loadout can't source it): change both together.
export const setupBrew = program("setup-brew", {
  description: "Homebrew installed and owned by the login user",
  installWith: [
    // Linux: /home/linuxbrew, reclaimed for the login user, after Homebrew's
    // own build prerequisites.
    custom("linux", {
        module: () => import("./.loadout/setup-brew.ts"),
        needsSudo: true,
        dependsOn: [curl, git, gcc, procpsNg],
        addsToPath: { brew: "/home/linuxbrew/.linuxbrew/bin" },
      }),
    // macOS: the official installer into /opt/homebrew, with Xcode's command
    // line tools. NONINTERACTIVE=1 makes it run `sudo -n`, which fails without
    // cached credentials: needsSudo has loadout ask for the password first.
    custom("macos", {
        installCommand: 'NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"',
        needsSudo: true,
        versionCommand: runFile(".loadout/brew.ts", "--version"),
        versionRegex: /Homebrew ([0-9][0-9.]*)/,
        addsToPath: { brew: "/opt/homebrew/bin" },
      }),
  ],
});

// Homebrew must exist and be writable by the login user first.
brewInstaller.needs(setupBrew);

brewCaskInstaller.needs(setupBrew);

brewTap.needs(setupBrew);

brewTapCask.needs(setupBrew);
