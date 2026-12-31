// The attach picker lists open spaces, bench's saved sessions that aren't open, worktrees without a
// space in the focused terminal's repo, and zoxide's folders in one filtered list. `herdr-attach list` makes the
// entries and `herdr-attach open` does what picking one means (the logic and its tests live there);
// this is only the dialog. Type to filter (every word must match), up/down to move, ctrl-j/ctrl-k to
// jump a section, enter to open, esc to close. `mod.open:attach` again closes it.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { closeOverlay, exec, focused, home, notify, props, shared, theme } from "herdr";

const SECTIONS = [
  ["space", "Spaces"],
  ["session", "Sessions"],
  ["worktree", "Worktrees"],
  ["dir", "Folders"],
];

/** The dialog's frame (mod.json turns Herdr's off): the Omarchy layout's square one while it shows, else Herdr's own. */
const framed = (el, t, omarchy) => omarchy
  ? el.border(2).border_color(t.accent)
  : el.border(1).border_color(t.border).rounded(8).shadow_lg();

export default class Attach extends View {
  init(_props, cx) {
    this.entries = undefined; // undefined: loading
    this.error = "";
    this.text = "";
    this.at = 0;
    this.input = InputState.new({ value: "", placeholder: "filter spaces, sessions, worktrees and folders" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.pick(cx));
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.bin = `${home()}/.local/bin/herdr-attach`;
    cx.spawn(async (cx) => {
      try {
        const cwd = focused()?.cwd;
        const r = await exec(this.bin, ["list", ...(cwd ? ["--cwd", cwd] : [])]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "herdr-attach list failed");
        this.entries = JSON.parse(r.stdout);
        // Start on the first entry that isn't the space already shown.
        this.at = Math.max(0, this.shown().findIndex((e) => !e.current));
      } catch (error) {
        this.entries = [];
        this.error = String(error?.message ?? error);
      }
      cx.notify();
      this.handle.focus();
      cx.timer.after(100, () => this.input.focus());
    });
  }

  /** The entries every word of the filter matches, in the list's order. */
  shown() {
    const words = this.text.toLowerCase().split(/\s+/).filter(Boolean);
    return (this.entries ?? []).filter((e) => {
      const hay = `${e.label} ${e.detail}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  pick(cx) {
    const entry = this.shown()[this.at];
    if (!entry || this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.bin, ["open", entry.kind, entry.value]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "herdr-attach open failed");
        this.close();
      } catch (error) {
        this.busy = false;
        notify({ title: "attach", body: String(error?.message ?? error), level: "error" });
        cx.notify();
      }
    });
  }

  /** The index of the first entry of the next (dir 1) or previous (-1) section, wrapping; the cursor's own section is skipped. */
  jump(dir) {
    const rows = this.shown();
    if (!rows.length) return this.at;
    const starts = [];
    rows.forEach((e, i) => { if (i === 0 || rows[i - 1].kind !== e.kind) starts.push(i); });
    const here = starts.filter((s) => s <= this.at).length - 1;
    return starts[(here + dir + starts.length) % starts.length];
  }

  key(e, cx) {
    const n = this.shown().length;
    const m = e.modifiers ?? {};
    if (e.key === "escape") return this.close();
    if (e.key === "enter") this.pick(cx);
    else if ((e.key === "down" || e.key === "up") && n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
    else if (m.control && (e.key === "j" || e.key === "k")) this.at = this.jump(e.key === "j" ? 1 : -1);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(t, e, i, userHome) {
    const on = i === this.at;
    const omarchy = shared("layout") === "omarchy";
    const detail = e.detail.startsWith(userHome) ? `~${e.detail.slice(userHome.length)}` : e.detail;
    return v_flex()
      .id(`attach-${i}`)
      .flex_none()
      .h(44)
      .px(10)
      .justify_center()
      .rounded(omarchy ? 0 : 7)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.at = i; this.pick(cx); })
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(e.label))
          .when(e.current, (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("current"))),
      )
      .child(div().truncate().text_size(11.5).text_color(t.dim).child(detail));
  }

  render() {
    const t = theme();
    const omarchy = shared("layout") === "omarchy";
    const rows = this.shown();
    const userHome = home();
    const children = [];
    rows.forEach((e, i) => {
      if (i === 0 || rows[i - 1].kind !== e.kind)
        children.push(div().flex_none().px(10).pt(i === 0 ? 2 : 10).pb(2).text_size(11).text_color(t.dim).child(SECTIONS.find(([k]) => k === e.kind)?.[1] ?? e.kind));
      children.push(this.row(t, e, i, userHome));
    });
    return framed(v_flex(), t, omarchy)
      .id("attach")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(omarchy ? 12 : 16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().child(div().flex_1().font_semibold().text_color(t.foreground).child("Attach")).child(div().text_size(11).text_color(t.dim).child(this.entries ? `${rows.length}/${this.entries.length}` : "")))
      .when(this.entries === undefined, (el) => el.child(div().text_color(t.muted).child("…")))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .when(this.entries !== undefined && !this.error, (el) =>
        el
          .child(Input.new(this.input).h(32).px(10).items_center().rounded(omarchy ? 0 : 6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
          .child(
            div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(
                v_flex()
                  .id("attach-list")
                  .size_full()
                  .overflow_y_scroll()
                  .children(children)
                  .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("Nothing matches."))),
              )
              .child(Scrollbar.vertical("attach-list").absolute().inset_0()),
          ),
      )
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child("↑↓ choose · ctrl-j/k section · ↵ open · esc close"));
  }
}
