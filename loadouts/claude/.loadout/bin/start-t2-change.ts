// start-t2-change [-a agy|claude|codex] [-p prompt] [name]
// start-t2-change --list
// start-t2-change --drop [--force] <name>
// start-t2-change --finish <name>
//
// Sessions on T2 Macs on Omarchy (the T2 packages, the Omarchy and ISO forks),
// from omarchy-t2-hq, each a Herdr space. The agent (agy, or the one -a names)
// gets T2_HQ_SESSION, which omarchy-t2-hq's AGENTS.md reads. How sessions are
// opened, listed and dropped is #home-session's, the mechanics this shares
// with other home repos' launchers and nothing else.
import { startHomeSession } from "#home-session";

if (import.meta.main) process.exit(await startHomeSession("omarchy-t2-hq", "start-t2-change", "T2_HQ", process.argv.slice(2)));
