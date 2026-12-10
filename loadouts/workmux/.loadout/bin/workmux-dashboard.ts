// Runs `workmux dashboard` from kitty's overlay (kitty.conf's ctrl+cmd+shift+a),
// a tmux popup (tmux.conf's prefix + W, which works over ssh) or a Rex
// terminal. The first two have no login shell's environment: kitty's PATH has no
// Homebrew, so on macOS workmux can't find tmux and reports "No tmux server
// running", and on Linux workmux isn't found at all and the overlay closes at
// once. Put Homebrew first (brew-prefix.sh), and pin the backend, by the same
// rule as workmux.plugin.zsh: kitty sets KITTY_WINDOW_ID in the overlay, and a
// tmux server started from kitty hands it to its popups too, which would
// otherwise make workmux pick the kitty backend and find no agents.

if (import.meta.main) {
  const home = process.env.HOME!;
  const brew = Bun.spawnSync(["sh", "-c", '. "$1" && printf %s "$BREW_PREFIX"', "sh", `${home}/.local/lib/brew-prefix.sh`]);
  if (brew.exitCode !== 0) {
    process.stderr.write(`workmux-dashboard: ${home}/.local/lib/brew-prefix.sh failed (exit ${brew.exitCode})\n`);
    process.exit(1);
  }
  const PATH = `${home}/.local/bin:${brew.stdout.toString()}/bin:${process.env.PATH}`;
  const WORKMUX_BACKEND = !process.env.TMUX && process.env.REX_BLOCK ? "rex" : "tmux";
  const workmux = Bun.which("workmux", { PATH });
  if (!workmux) {
    process.stderr.write("workmux-dashboard: workmux isn't on PATH\n");
    process.exit(1);
  }
  const env = { ...process.env, PATH, WORKMUX_BACKEND };
  process.exit(await Bun.spawn([workmux, "dashboard"], { env, stdio: ["inherit", "inherit", "inherit"] }).exited);
}
