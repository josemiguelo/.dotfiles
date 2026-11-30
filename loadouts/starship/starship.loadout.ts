// starship: the prompt. Its config is home/private_dot_config/starship.toml.
import { program } from "loadout";
import { brewInstaller } from "#installers/brew";
import { omarchyInstaller } from "#installers/omarchy";

// The shell prompt.
export const starship = program("starship", { installWith: [brewInstaller, omarchyInstaller] });
