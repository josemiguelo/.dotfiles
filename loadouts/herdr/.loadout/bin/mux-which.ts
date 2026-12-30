// Prints `herdr` in a Herdr terminal, for what can't import #mux (shell
// scripts, agents); the rule is in lib/mux.ts. Exits 1, saying what to set,
// when the terminal isn't Herdr's or it's unclear.
//
//   mux-which
import { resolveMux } from "#mux";

try {
  console.log(resolveMux());
} catch (error) {
  process.stderr.write(`mux-which: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
