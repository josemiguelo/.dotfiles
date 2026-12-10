// open <file|url>...: xdg-open detached from the terminal, like macOS's open;
// ported from Omarchy's bash aliases (default/bash/aliases). Linux only
// (zsh's .chezmoiignore keeps it off macOS, where /usr/bin/open is the real
// one). It returns at once: xdg-open runs on in its own session, its output
// dropped, so closing the terminal doesn't take it along.
import { spawn } from "node:child_process";

if (import.meta.main) {
  if (!Bun.which("xdg-open", { PATH: process.env.PATH ?? "" })) {
    console.error("open: needs xdg-open (xdg-utils)");
    process.exit(1);
  }
  spawn("xdg-open", process.argv.slice(2), { detached: true, stdio: "ignore", env: process.env }).unref();
}
