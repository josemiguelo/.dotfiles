// start-dotfiles-change [-a agy|claude|codex] [-p prompt] [name]
// start-dotfiles-change --list
// start-dotfiles-change --drop [--force] <name>
// start-dotfiles-change --finish <name>
//
// Sessions on the loadout repos (.dotfiles, loadout, its wiki, skills), from
// loadout-hq, each a Herdr space. The agent (agy, or the one -a names) gets
// LOADOUT_HQ_SESSION, which loadout-hq's AGENTS.md reads. How sessions are
// opened, listed and dropped is #home-session's, the mechanics this shares
// with other home repos' launchers and nothing else.
import { startHomeSession } from "#home-session";

if (import.meta.main) process.exit(await startHomeSession("loadout-hq", "start-dotfiles-change", "LOADOUT_HQ", process.argv.slice(2)));
