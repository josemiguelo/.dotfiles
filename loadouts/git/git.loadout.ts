import { program, script } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const git = program("git", { installWith: [omarchyInstaller] });

// Identity and delta as pager, written into ~/.gitconfig (not a chezmoi file).
export const setupGit = script("setup-git", { description: "git identity and delta configuration", module: () => import("./.loadout/setup-git.ts") });
