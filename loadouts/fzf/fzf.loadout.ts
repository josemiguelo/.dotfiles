// fzf: the fuzzy finder. Its zsh side lives in zsh's conf.d/ and plugins/.
import { brewInstaller, omarchyInstaller, program } from "loadout";

export const fzf = program("fzf", { installWith: [brewInstaller, omarchyInstaller] });
