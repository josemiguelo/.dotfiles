import { program } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";

// OpenAI's Codex CLI: a cask on macOS; on Omarchy it comes from mise, so it
// isn't mapped there.
export const codex = program("codex", { description: "OpenAI Codex CLI", installWith: [brewCaskInstaller] });
