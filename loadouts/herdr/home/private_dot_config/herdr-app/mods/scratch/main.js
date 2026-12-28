// A floating scratch terminal for each space. `mod.open:scratch` opens a dialog with the current
// space's own shell, named "scratch-<space>" and started in the space's folder; it outlives the
// dialog. Running it again closes the dialog (a toggle, so one key or palette entry does both).
// From another space with the dialog open, it closes that one and opens this space's.
// A dialog, not a window: Herdr gives the keyboard to a dialog's terminal as it opens, and to a
// window's only on a click (herdrdev/herdr-app#781). This launcher is a window itself (mod.json):
// closing a dialog after opening another takes the keyboard from the new one's terminal.
// While the Omarchy layout shows it has the look of its tiles: square, with an accent border.
import { View, div } from "gpui-kit";
import { openOverlay, closeOverlay, hc, props, notify, shared, setShared, focused, spaces, home } from "herdr";

const SHARED = "scratch.window";

/** The current space: its id, a terminal name for it, and its folder. */
function currentSpace() {
  const id = focused()?.space;
  const space = spaces().find((s) => s.id === id);
  if (!id || !space) throw new Error("no current space");
  // A terminal name is 1-32 of a-z 0-9 - _
  const name = `scratch-${id.replace(/[^a-z0-9]/g, "").slice(-20)}`;
  return { id, name, folder: space.machine ? null : space.folder || home() };
}

/** The address of the space's live scratch terminal, started on first use. */
async function terminal({ name, folder }) {
  const got = await hc(["get", name, "--json"]);
  if (got.code === 0) {
    const t = JSON.parse(got.stdout);
    if (t.state === "live") return t.address;
  }
  const args = ["run", "--bg", "--json", "--name", name, "--no-parent"];
  if (folder) args.push("--cwd", folder);
  const run = await hc(args);
  if (run.code !== 0) throw new Error(run.stderr || "hc run failed");
  return JSON.parse(run.stdout).address;
}

export default class Scratch extends View {
  async init(_props, cx) {
    const self = props().overlay;
    try {
      const here = currentSpace();
      const open = shared(SHARED);
      if (open) {
        setShared(SHARED, null);
        try {
          closeOverlay(open.id);
        } catch {} // closed already some other way (its terminal ended, a layout switch)
        if (open.space === here.id) return;
      }
      const address = await terminal(here);
      const omarchy = shared("layout") === "omarchy";
      const id = openOverlay({
        ...(omarchy ? { frame: "none" } : {}),
        kind: "dialog",
        modal: true, // a click beside it doesn't close it
        width: 0.75, // up to 1: a share of the app's window
        height: 0.75,
        layout: {
          type: "column",
          ...(omarchy ? { border: { width: 2, color: "accent" }, background: "background" } : {}),
          children: [
            { type: "block", size: { px: omarchy ? 30 : 26 }, content: { mod: "scratch-bar", props: { space: here.id, omarchy } } },
            { type: "block", content: { terminal: address } },
          ],
        },
      });
      setShared(SHARED, { id, space: here.id });
    } catch (error) {
      notify({ title: "scratch", body: String(error?.message ?? error), level: "error" });
    } finally {
      closeOverlay(self);
    }
  }

  render() {
    return div();
  }
}
