// bench, the CLI for worktrees, terminal sessions and coding agents
// (josemiguelo/bench). It has no releases: it's built from source here. Its
// config is home/private_dot_config/bench/config.toml.tmpl. It builds with
// mise's bun, which mise-tools-later installs.
import { script } from "loadout";
import { miseToolsLater } from "#tool/mise/mise";

// New commits in its repo are updates to pick.
export const benchInstall = script("bench-install", {
  description: "build and link the bench CLI from ~/Repos/gh/josemiguelo/bench into ~/.local/bin/bench",
  module: () => import("./.loadout/bench-install.ts"),
  updates: () => import("./.loadout/outdated-bench.ts"),
  runAfter: [miseToolsLater],
  canWait: "builds bench from source; nothing in core setup needs it",
});

// Antigravity and Codex choose their conversation IDs: the hooks report them to
// bench, so opening a session again resumes its conversation.
export const benchAgentHooks = script("bench-agent-hooks", {
  description: "global SessionStart hooks recording bench agent conversation IDs",
  module: () => import("./.loadout/bench-agent-hooks.ts"),
  runAfter: [benchInstall],
  canWait: "startup hooks for bench-managed coding agents; nothing in setup needs them",
});
