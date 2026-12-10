// ff [fzf options]: fzf over the files below, with a preview (#ff); prints
// what's picked.
import { ff } from "#ff";

if (import.meta.main) process.exit((await ff(process.argv.slice(2))).code);
