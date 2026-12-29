// The command palette's registry (~/.config/command-palette/commands and commands.local, the ones
// kitty's ctrl+cmd+p and Rex's palette read) as a filtered list. Picking one asks what it needs, as
// Rex does (one titled question each for a line that lists them, one line of arguments otherwise,
// none for `no-args`), then runs it in a new tab of this space (or a new space when none is open),
// in the focused terminal's folder (or home).
// `herdr-commands` reads the registry fresh each time the dialog opens and builds the tab (its
// logic and tests live there); this is only the dialog. esc closes it, or goes back from a question.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { closeOverlay, exec, focused, home, notify, props, shared, theme } from "herdr";

/** The dialog's frame (mod.json turns Herdr's off): the Omarchy layout's square one while it shows, else Herdr's own. */
const framed = (el, t, omarchy) => omarchy
  ? el.border(2).border_color(t.accent)
  : el.border(1).border_color(t.border).rounded(8).shadow_lg();

export default class Commands extends View {
  init(_props, cx) {
    this.entries = undefined; // undefined: loading
    this.error = "";
    this.text = "";
    this.at = 0;
    this.entry = null; // the command being asked about
    this.answers = [];
    this.busy = false;
    this.bin = `${home()}/.local/bin/herdr-commands`;
    this.input = InputState.new({ value: "", placeholder: "type to filter, or answer the question" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      if (!this.entry) this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.bin, ["list"]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "herdr-commands list failed");
        this.entries = JSON.parse(r.stdout);
      } catch (error) {
        this.entries = [];
        this.error = String(error?.message ?? error);
      }
      cx.notify();
      this.handle.focus();
      cx.timer.after(100, () => this.input.focus());
    });
  }

  shown() {
    const words = this.text.toLowerCase().split(/\s+/).filter(Boolean);
    return (this.entries ?? []).filter((e) => {
      const hay = `${e.name} ${e.description}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  /** What the input is asking: a question's title, or null while choosing a command. */
  prompt() {
    if (!this.entry) return null;
    if (this.entry.mode === "ask") return this.entry.questions[this.answers.length];
    return "Arguments (enter alone runs it with none)";
  }

  close() {
    closeOverlay(props().overlay);
  }

  back(cx) {
    if (!this.entry) return this.close();
    this.entry = null;
    this.answers = [];
    this.text = "";
    this.input.set_value("");
    cx.notify();
  }

  start(entry, cx) {
    this.entry = entry;
    this.answers = [];
    this.text = "";
    this.input.set_value("");
    if (entry.mode === "no-args") return this.run(["--args", ""], cx);
    cx.notify();
  }

  submit(cx) {
    if (this.busy) return;
    if (!this.entry) {
      const entry = this.shown()[this.at];
      if (entry) this.start(entry, cx);
      return;
    }
    const typed = this.input.value();
    if (this.entry.mode === "ask") {
      if (!typed.trim()) return; // every answer is needed
      if (this.answers.length + 1 < this.entry.questions.length) {
        this.answers.push(typed);
        this.text = "";
        this.input.set_value("");
        return cx.notify();
      }
      return this.run([...this.answers, typed].flatMap((a) => ["--answer", a]), cx);
    }
    this.run(["--args", typed], cx);
  }

  run(extra, cx) {
    const e = this.entry;
    const f = focused();
    const target = f?.space ? ["--space", f.space] : ["--new-space"];
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.bin, ["run", ...target, "--folder", f?.cwd || home(), "--name", e.name, "--command", e.command, ...extra]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "herdr-commands run failed");
        this.close();
      } catch (error) {
        this.busy = false;
        if (e.mode === "no-args") this.entry = null;
        notify({ title: e.name, body: String(error?.message ?? error), level: "error" });
        cx.notify();
      }
    });
  }

  key(e, cx) {
    if (e.key === "escape") return this.back(cx);
    if (this.entry) return;
    const n = this.shown().length;
    if (e.key === "enter") this.submit(cx);
    else if ((e.key === "down" || e.key === "up") && n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(t, e, i) {
    const on = i === this.at;
    const omarchy = shared("layout") === "omarchy";
    return v_flex()
      .id(`command-${i}`)
      .flex_none()
      .h(44)
      .px(10)
      .justify_center()
      .rounded(omarchy ? 0 : 7)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { this.at = i; this.submit(cx); })
      .child(div().truncate().text_color(t.foreground).child(e.name))
      .child(div().truncate().text_size(11.5).text_color(t.dim).child(e.description));
  }

  render() {
    const t = theme();
    const omarchy = shared("layout") === "omarchy";
    const rows = this.shown();
    const asking = this.entry;
    const title = asking ? asking.name : "My commands";
    const footer = asking ? "↵ next · esc back" : "↑↓ choose · ↵ run · esc close";
    return framed(v_flex(), t, omarchy)
      .id("commands")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(omarchy ? 12 : 16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().child(div().flex_1().font_semibold().text_color(t.foreground).child(title)).child(div().text_size(11).text_color(t.dim).child(!asking && this.entries ? `${rows.length}/${this.entries.length}` : this.busy ? "running…" : "")))
      .when(this.entries === undefined, (el) => el.child(div().text_color(t.muted).child("…")))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .when(Boolean(asking), (el) => el.child(div().text_color(t.muted).child(this.prompt() ?? "")))
      .when(this.entries !== undefined && !this.error, (el) =>
        el.child(Input.new(this.input).h(32).px(10).items_center().rounded(omarchy ? 0 : 6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground)),
      )
      .when(!asking && this.entries !== undefined && !this.error, (el) =>
        el.child(
          div()
            .relative()
            .flex_1()
            .min_h(0)
            .child(
              v_flex()
                .id("commands-list")
                .size_full()
                .overflow_y_scroll()
                .children(rows.map((e, i) => this.row(t, e, i)))
                .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("Nothing matches."))),
            )
            .child(Scrollbar.vertical("commands-list").absolute().inset_0()),
        ),
      )
      .when(Boolean(asking), (el) => el.child(div().flex_1()))
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child(footer));
  }
}
