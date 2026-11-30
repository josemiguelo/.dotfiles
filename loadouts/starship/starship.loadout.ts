// starship: the prompt. Its config is home/private_dot_config/starship.toml.
import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

// The shell prompt.
export const starship = program("starship", { installWith: [brewInstaller, omarchyInstaller] });
