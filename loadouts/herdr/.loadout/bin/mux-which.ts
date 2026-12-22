// The multiplexer this terminal is in (`tmux`, `rex` or `herdr`), for the shell
// scripts and Neovim code that can't import #mux; the rule is in lib/mux.ts.
// Exits 1, saying what to set, when the terminal is none of them or two.
//
//   mux-which
import { resolveMux } from "#mux";

try {
  console.log(resolveMux());
} catch (error) {
  process.stderr.write(`mux-which: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
