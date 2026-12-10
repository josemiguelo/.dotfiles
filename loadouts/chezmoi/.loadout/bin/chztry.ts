// chztry <program> [args...]: the program on the feature worktree's configs,
// rendered into a preview home, without applying anything to $HOME (#chz
// tryIn says how).
import { tryIn } from "#chz";

if (import.meta.main) process.exit(await tryIn(process.argv.slice(2)));
