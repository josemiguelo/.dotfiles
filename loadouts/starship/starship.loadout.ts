// starship: the prompt. Its config is home/private_dot_config/starship.toml.
import { brewInstaller, omarchyInstaller, program } from "loadout";

// The shell prompt.
export const starship = program("starship", { installWith: [brewInstaller, omarchyInstaller] });
