import { program, script } from "loadout";
import { brewTap } from "#installers/brew";

// From its author's tap (no tmux dependency; Homebrew Core's formula adds one).
export const workmux = program("workmux", {
  description: "git worktrees: make, merge and remove them",
  installWith: [brewTap({ tap: "raine/workmux" })],
});

export const workmuxLink = script("workmux-link", {
  description: "link brew's workmux into ~/.local/bin and suppress its agent setup prompts",
  module: () => import("./.loadout/link.ts"),
  runAfter: [workmux],
});

export const workmuxAgentsCleanup = script("workmux-agents-cleanup", {
  description: "remove retired workmux agent hooks and skills",
  module: () => import("./.loadout/agents-cleanup.ts"),
  canWait: "one-time cleanup of retired workmux agent hooks and skills",
});
