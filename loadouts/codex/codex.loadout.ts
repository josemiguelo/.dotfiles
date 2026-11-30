import { program } from "loadout";
import { brewCaskInstaller } from "#installers/brew";

// OpenAI's Codex CLI: a cask on macOS; on Omarchy it comes from mise, so it
// isn't mapped there.
export const codex = program("codex", { description: "OpenAI Codex CLI", installWith: [brewCaskInstaller] });
