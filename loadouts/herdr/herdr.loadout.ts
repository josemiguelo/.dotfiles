// Herdr, the desktop app for terminals and coding agents (herdrdev/herdr-app),
// and herdr-core, the server its terminals run in. Not the Herdr TUI, the older
// terminal app: Homebrew's `herdr` formula and the AUR's `herdr`/`herdr-bin`.
// The two don't share agents.
import { custom, program, script } from "loadout";
import { brewCaskInstaller } from "#installers/brew";

// The app doesn't carry a core and no package installs one: Herdr's own
// installer puts it in ~/.local/bin (on macOS as a signed Herdr Core.app),
// where the app keeps it current. A pacman-owned one (the AUR's herdr-core-bin,
// in /usr/bin) is a folder the app can't write, so it couldn't update it.
export const herdrCore = program("herdr-core", {
  description: "herdr-core (hc), the server Herdr's terminals run in",
  installWith: [custom({ installCommand: "curl -fsSL https://releases.herdr.dev/core/install.sh | sh" })],
  // A fresh shell may not have ~/.local/bin on PATH yet.
  searchPath: ["$HOME/.local/bin"],
  // Prints "hc <version>".
  versionCommand: "herdr-core --version",
});

// The agent skill for herdr-core, this repo's in place of Herdr's own: hc for
// sub-agents and background work inside Herdr, the agent's own anywhere else.
export const herdrCoreSkill = script("herdr-core-skill", {
  description: "the herdr-core agent skill (hc inside Herdr only), for Claude Code, Codex, Gemini CLI and Antigravity",
  module: () => import("./.loadout/herdr-core-skill.ts"),
  runAfter: [herdrCore],
  canWait: "a skill for coding agents; nothing in setup needs it",
});

// macOS: the cask, Apple Silicon only (brew refuses an Intel Mac); the app
// updates itself in /Applications. Omarchy: its own command for it,
// omarchy-install-ai-herdr, which runs Herdr's installer (the x86-64/ARM64
// build in ~/.local/share/herdr-app and a launcher entry beside it, checked
// against the release's sha256; the app updates itself there, so pacman and
// `omarchy update` don't own it; it needs a working Vulkan driver), then fixes
// the icon, writes Omarchy's keys.json (Herdr's defaults and the terminal
// herdr's keys, so herdr-keys has a file to add to), opens the app and picks
// its Omarchy theme once the window answers.
// Its version: the cask's on macOS, `herdr-app --version` ("herdr-app <version>") on Omarchy.
export const herdrApp = program("herdr-app", {
  description: "Herdr desktop app for terminals and coding agents",
  dependsOn: [herdrCore],
  canWait: "a desktop app download; nothing in setup needs it",
  installWith: [
    brewCaskInstaller,
    custom("omarchy-command", { installCommand: "omarchy-install-ai-herdr", versionCommand: "herdr-app --version" }),
  ],
  // A fresh shell may not have ~/.local/bin on PATH yet.
  searchPath: ["$HOME/.local/bin"],
});

// Omarchy: global SessionStart hooks for Antigravity, Claude Code, Codex and
// Gemini CLI that load herdr-core's skill, `hc --skill` and `herdr-app --skill`
// into context automatically when starting inside Herdr (`herdr-agent-context`).
export const herdrAgentHooks = script("herdr-agent-hooks", {
  description: "global SessionStart hooks loading herdr-core, hc and herdr-app skills inside Herdr",
  module: () => import("./.loadout/herdr-agent-hooks.ts"),
  runAfter: [herdrCore, herdrApp, herdrCoreSkill],
  canWait: "startup hooks for coding agents inside Herdr; nothing in setup needs them",
});

// The keys of the app's settings.json a machine sets (merged leaf-by-leaf, the
// rest left to the app): telemetry, updates (off under Homebrew, as Herdr
// advises), font, terminal display options, sounds, wallpaper and per-layout
// Settings > Look options. A machine says which, as `herdrSettings({ ... })`.
export const herdrSettings = script("herdr-settings", {
  description: "set the Herdr app's chosen settings and layout options in its settings.json",
  module: () => import("./.loadout/herdr-settings.ts"),
  rules: () => import("./.loadout/herdr-settings.rules.ts"),
  runAfter: [herdrApp],
  canWait: "settings of an app that installs later",
});

// The chords of the app's keys.json "global" section a machine adds, the rest left alone:
// `herdrKeys({ global: { "ctrl-cmd-a": "mod.open:attach" } })`, for the attach and commands
// mods (home/private_dot_config/herdr-app/mods). Needs Herdr to have started once, which writes keys.json.
export const herdrKeys = script("herdr-keys", {
  description: "add chosen chords to the Herdr app's keys.json, keeping the rest",
  module: () => import("./.loadout/herdr-keys.ts"),
  rules: () => import("./.loadout/herdr-keys.rules.ts"),
  runAfter: [herdrApp],
  canWait: "keys of an app that installs later",
});

// The `omarchy` layout, its mods and keys, from the herdr-omarchy repo, whose new
// commits are updates to pick. After herdrKeys: both write keys.json.
export const herdrOmarchyLayout = script("herdr-omarchy-layout", {
  description: "Herdr's omarchy layout and mods, from the herdr-omarchy repo",
  module: () => import("./.loadout/herdr-omarchy-layout.ts"),
  updates: () => import("./.loadout/outdated-herdr-omarchy-layout.ts"),
  runAfter: [herdrApp, herdrKeys],
  canWait: "looks of an app that installs later",
});

// Omarchy: Herdr follows the Omarchy theme in light and dark; the theme is
// picked per layout, so after the layout herdrOmarchyLayout shows.
export const herdrOmarchyTheme = script("herdr-omarchy-theme", {
  description: "Herdr in the Omarchy theme's colors, light and dark",
  module: () => import("./.loadout/herdr-omarchy-theme.ts"),
  runAfter: [herdrApp, herdrOmarchyLayout],
  canWait: "colors of an app that installs later",
});
