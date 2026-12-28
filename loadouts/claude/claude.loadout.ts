// Claude Code: a self-updating binary from claude.ai/install.sh, not managed
// by a package manager; and the skills repo its sessions use.
import { custom, program, script } from "loadout";

export const claude = program("claude", {
  description: "Claude Code CLI",
  installWith: [custom({ installCommand: "curl -fsSL https://claude.ai/install.sh | bash" })],
  // A fresh shell may not have ~/.local/bin on PATH yet.
  searchPath: ["$HOME/.local/bin"],
  versionCommand: "claude --version",
  // Is the binary behind the latest published release?
  updates: () => import("./.loadout/outdated-claude.ts"),
});

// The keys of ~/.claude/settings.json every machine sets, the rest left to
// Claude: transcripts kept for 180 days.
export const claudeSettings = script("claude-settings", {
  description: "set Claude Code's shared settings (transcripts kept 180 days) in ~/.claude/settings.json",
  module: () => import("./.loadout/claude-settings.ts"),
});

export const skillsRepo = script("skills-repo", {
  description: "clone the skills repo (bare + worktree) and symlink its skills into ~/.claude/skills and ~/.agents/skills",
  module: () => import("./.loadout/skills-repo.ts"),
});
