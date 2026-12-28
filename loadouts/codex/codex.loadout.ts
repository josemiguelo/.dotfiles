// OpenAI's Codex CLI: a Homebrew cask on macOS; on Omarchy, Omarchy's own
// `omarchy-install-ai-cli codex` (installs the openai-codex package from
// Omarchy's repository so `omarchy update` keeps it current, plus its account
// dispatcher, Herdr hooks, launcher and shared ~/.agents/AGENTS.md).
import { custom, program, script } from "loadout";
import { brewCaskInstaller } from "#installers/brew";

export const codex = program("codex", {
  description: "OpenAI Codex CLI",
  installWith: [
    custom("omarchy-command", { installCommand: "omarchy-install-ai-cli codex" }),
    brewCaskInstaller,
  ],
  versionCommand: "codex --version",
});

// The keys of ~/.codex/config.toml every machine sets, the rest left to Codex:
// features.hooks = true so project .codex/hooks.json (SessionStart) and
// workmux's hooks run, and ~/.codex exists before workmux-setup runs.
export const codexSettings = script("codex-settings", {
  description: "set Codex's shared settings (features.hooks = true) in ~/.codex/config.toml",
  module: () => import("./.loadout/codex-settings.ts"),
});
