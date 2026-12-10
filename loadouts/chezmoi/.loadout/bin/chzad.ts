// chzad [args...]: loadout chezmoi add, which writes into the tool folder;
// refused inside a feature worktree (#chz says why).
import { write } from "#chz";

if (import.meta.main) process.exit(await write(["add", ...process.argv.slice(2)]));
