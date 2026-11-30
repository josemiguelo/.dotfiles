// fzf: the fuzzy finder. Its zsh side lives in zsh's conf.d/ and plugins/.
import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

export const fzf = program("fzf", { installWith: [brewInstaller, omarchyInstaller] });
