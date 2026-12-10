// chzap [args...]: loadout chezmoi apply; refused inside a feature worktree
// (#chz says why).
import { write } from "#chz";

if (import.meta.main) process.exit(await write(["apply", ...process.argv.slice(2)]));
