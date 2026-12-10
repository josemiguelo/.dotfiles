// Set the focused workspace's layout, and only its: tiling (dwindle),
// scrolling or floating. Omarchy has a cycle for that
// (omarchy-hyprland-workspace-layout-toggle, SUPER + L, forward or back) and
// a setting for the other workspaces' default, not a "set"; any layout is one
// step of the cycle away, forward or back, so this takes that step and
// Omarchy's toggle does the rest: applying it, saving it for the next login,
// its notification, the bar and the dock. A layout already on is left alone.
// Run by the Omarchy menu's entries (omarchy-workspace-layout-menu), by name.
// usage: omarchy-workspace-layout-set <tiling|dwindle|scrolling|floating>

function fail(message: string, code = 1): never {
  console.error(message);
  process.exit(code);
}

/** argv's output, trimmed; a failure ends this too. */
function sh(...argv: string[]) {
  const p = Bun.spawnSync(argv, { env: process.env, stderr: "inherit" });
  if (!p.success) fail(`${argv.join(" ")} failed (exit ${p.exitCode})`);
  return p.stdout.toString().trim();
}

const current = () => sh("omarchy-hyprland-workspace-layout-current");
// Steps that go back in the cycle; the others go forward (a layout outside
// the cycle too: forward takes it to dwindle).
const back = new Set(["dwindle>floating", "floating>scrolling", "scrolling>dwindle"]);

function main(arg = "") {
  let want: string;
  if (arg === "tiling" || arg === "dwindle") want = "dwindle";
  else if (arg === "scrolling" || arg === "floating") want = arg;
  else fail("usage: omarchy-workspace-layout-set <tiling|dwindle|scrolling|floating>", 2);

  // The cycle is dwindle → scrolling → floating → dwindle. A layout outside it
  // (Hyprland's master) steps to dwindle first, so three steps always reach it.
  for (let step = 0; step < 3; step++) {
    const now = current();
    if (now === want) return 0;
    if (back.has(`${now}>${want}`)) sh("omarchy-hyprland-workspace-layout-toggle", "back");
    else sh("omarchy-hyprland-workspace-layout-toggle");
  }
  if (current() !== want) fail(`the workspace isn't ${want} after the toggle`);
  return 0;
}

if (import.meta.main) process.exit(main(process.argv[2]));
