// Antigravity CLI (agy), Google's terminal coding agent. Not the Antigravity
// IDE or the Antigravity desktop app, which are separate products.
import { custom, program, script } from "loadout";

// Omarchy: its own command, `omarchy install ai cli agy`, which installs the
// antigravity-cli package from Omarchy's repository (pacman and `omarchy
// update` keep it current; no password in the machine's own session), then
// adds its account dispatcher, Herdr's hooks, a launcher and the shared
// ~/.agents/AGENTS.md, and sets altScreenMode in
// ~/.gemini/antigravity-cli/settings.json. macOS: Google's installer, which
// puts the binary in ~/.local/bin and runs `agy install` for the shell.
export const agy = program("agy", {
  description: "Antigravity CLI (agy), Google's terminal coding agent",
  installWith: [
    custom("omarchy-command", { installCommand: "omarchy-install-ai-cli agy" }),
    custom("official-script", { installCommand: "curl -fsSL https://antigravity.google/cli/install.sh | bash" }),
  ],
  // A fresh shell may not have ~/.local/bin on PATH yet.
  searchPath: ["$HOME/.local/bin"],
  versionCommand: "agy --version",
});

// The keys of ~/.gemini/antigravity-cli/settings.json every machine sets, the
// rest left to agy and Omarchy: Auto mode with terminal sandbox on, plus
// global sandbox paths (Homebrew, loadout bun wrapper, herdr-app) and Herdr
// CLI allow rules.
export const agySettings = script("agy-settings", {
  description: "set Antigravity CLI's shared settings (auto mode, terminal sandbox, global brew/loadout/herdr rules) in ~/.gemini/antigravity-cli/settings.json",
  module: () => import("./.loadout/agy-settings.ts"),
});
