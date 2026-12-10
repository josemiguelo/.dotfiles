// chzdi [args...]: loadout chezmoi diff, of the feature worktree when inside
// one (#chz says why).
import { read } from "#chz";

if (import.meta.main) process.exit(await read(["diff", ...process.argv.slice(2)]));
