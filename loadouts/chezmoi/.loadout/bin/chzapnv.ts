// chzapnv [args...]: loadout chezmoi apply -nv (a dry run, verbose), of the
// feature worktree when inside one (#chz says why).
import { read } from "#chz";

if (import.meta.main) process.exit(await read(["apply", "-nv", ...process.argv.slice(2)]));
