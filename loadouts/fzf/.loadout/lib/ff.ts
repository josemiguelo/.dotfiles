// ff's picker, for ff and eff (loadouts/fzf/.loadout/bin): fzf over the files
// below, with a preview — bat for text and, straight in kitty, the image
// itself (kitty icat; through tmux it can't draw, so bat there). Ported from
// Omarchy's bash aliases (default/bash/aliases). fzf's palette is the
// shell's FZF_DEFAULT_OPTS, inherited: these run from the interactive shell.

const KITTY_PREVIEW =
  "case $(file --mime-type -b {}) in image/*) kitty icat --clear --transfer-mode=memory --stdin=no --place=${FZF_PREVIEW_COLUMNS}x${FZF_PREVIEW_LINES}@0x0 {} ;; *) bat --style=numbers --color=always {} ;; esac";
const BAT_PREVIEW = "bat --style=numbers --color=always {}";

/**
 * fzf with the preview and args (fzf's own options), on this terminal; what's
 * picked on stdout, or captured: fzf's status and the pick, its newline
 * dropped. Without fzf or bat it says so and fails.
 */
export async function ff(args: string[], { capture = false } = {}) {
  const missing = ["fzf", "bat"].filter((p) => !Bun.which(p, { PATH: process.env.PATH ?? "" }));
  if (missing.length) {
    console.error(`ff: needs ${missing.join(" and ")}`);
    return { code: 1, out: "" };
  }
  const preview = process.env.TERM === "xterm-kitty" ? KITTY_PREVIEW : BAT_PREVIEW;
  // env: process.env: Bun.spawn left to itself gets the environment this
  // process started with, not process.env as changed since.
  const p = Bun.spawn(["fzf", "--preview", preview, ...args], {
    env: process.env,
    stdin: "inherit",
    stdout: capture ? "pipe" : "inherit",
    stderr: "inherit",
  });
  const out = capture ? await new Response(p.stdout as ReadableStream).text() : "";
  return { code: await p.exited, out: out.replace(/\n$/, "") };
}
