// chzup [args...]: the main checkout pulled (fast-forward only), then
// loadout chezmoi apply; refused inside a feature worktree (#chz says why).
import { update } from "#chz";

if (import.meta.main) process.exit(await update(process.argv.slice(2)));
