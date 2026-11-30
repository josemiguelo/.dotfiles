import { program } from "loadout";
import { brewCaskInstaller } from "#installers/brew";

// The macOS launcher; its dotfiles are the script commands it runs.
export const raycast = program("raycast", { description: "Raycast launcher", installWith: [brewCaskInstaller] });
