import { program } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";

// The macOS launcher; its dotfiles are the script commands it runs.
export const raycast = program("raycast", { description: "Raycast launcher", installWith: [brewCaskInstaller] });
