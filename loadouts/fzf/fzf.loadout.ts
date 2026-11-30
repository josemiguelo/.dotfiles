// fzf: the fuzzy finder. Its zsh side lives in zsh's conf.d/ and plugins/.
import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

export const fzf = program("fzf", { installWith: [brewInstaller, omarchyInstaller] });
