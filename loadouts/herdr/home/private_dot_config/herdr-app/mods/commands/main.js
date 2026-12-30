// Filters the command palette's registry (~/.config/command-palette/commands and commands.local).
// Picking a command asks its titled questions, goes through its steps (typed, or picked from a list
// that starts with nothing highlighted; `herdr-commands probe` says which are skipped), or takes a
// line of arguments. A `no-args` command runs directly. The command runs in a new tab of this space
// (or a new space when none is open), in the focused terminal's folder (or home).
// `herdr-commands` reads the registry fresh each time the dialog opens and builds the tab (its
// logic and tests live there); this is only the dialog. esc goes back a step, or closes it.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { checking, closeOverlay, exec, focused, home, notify, props, shared, theme } from "herdr";

/** The dialog's frame (mod.json turns Herdr's off): the Omarchy layout's square one while it shows, else Herdr's own. */
const framed = (el, t, omarchy) => omarchy
  ? el.border(2).border_color(t.accent)
  : el.border(1).border_color(t.border).rounded(8).shadow_lg();

const MODES = ["args", "no-args", "ask", "steps"];

export default class Commands extends View {
  init(_props, cx) {
    this.entries = undefined; // undefined: loading
    this.error = "";
    this.text = "";
    this.at = 0;
    this.savedFilter = ""; // the list's filter and selection, for coming back to it
    this.savedAt = 0;
    this.entry = null; // the command being asked about
    this.answers = [];
    this.stepAnswers = {}; // a `steps` command's answers, by prompt id
    this.stepHistory = []; // the prompts shown so far, by index; the last one is showing
    this.choiceAt = -1; // -1: nothing highlighted
    this.busy = false; // a probe or the command's launch is running
    this.running = false; // the launch is
    this.turn = 0; // counts moves between steps: a probe from an earlier one is ignored
    this.bin = `${home()}/.local/bin/herdr-commands`;
    this.input = InputState.new({ value: "", placeholder: "type to filter, or answer the question" });
    this.input.on("change", (_e, cx) => {
      const text = this.input.value();
      if (text === this.text) return; // set_value's own: the list's selection stays
      this.text = text;
      if (!this.entry) this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    // Escape is the app's (it closes the overlay before on_key_down sees it):
    // a binding in our own key context, deeper in, comes first.
    try {
      cx.bind_keys([{ keystroke: "escape", action: "commands_escape", context: "Commands" }]);
    } catch {}
    if (checking()) { this.entries = []; return; }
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
      cx.timer.after(100, () => { if (!this.choices()) this.input.focus(); });
    });
  }

  shown() {
    const words = this.text.toLowerCase().split(/\s+/).filter(Boolean);
    return (this.entries ?? []).filter((e) => {
      const hay = `${e.name} ${e.description}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  /** The step showing; undefined for another mode, or while the first one is probed. */
  step() {
    return this.entry?.mode === "steps" ? this.entry.prompts[this.stepHistory.at(-1)] : undefined;
  }

  /** What the step showing picks from; undefined when the input is what's asked. */
  choices() {
    return this.step()?.from;
  }

  /** What's being asked: a question's title, or "" while choosing a command. */
  prompt() {
    if (!this.entry) return "";
    if (this.entry.mode === "steps") return this.step()?.choose ?? this.step()?.ask ?? "";
    if (this.entry.mode === "ask") return this.entry.questions[this.answers.length];
    return "Arguments (enter alone runs it with none)";
  }

  footer() {
    if (!this.entry) return "↑↓ choose · ↵ run · esc close";
    if (this.choices()) return "↑↓ choose · ↵ confirm · esc back";
    const more = this.entry.mode === "steps" ? this.stepHistory.at(-1) !== this.entry.prompts.length - 1
      : this.entry.mode === "ask" && this.answers.length + 1 < this.entry.questions.length;
    return more ? "↵ next · esc back" : "↵ run · esc back";
  }

  close() {
    closeOverlay(props().overlay);
  }

  setText(text) {
    this.text = text;
    this.input.set_value(text);
  }

  /** Back to the list of commands, its filter and selection as they were. */
  showList(cx) {
    this.entry = null;
    this.answers = [];
    this.stepAnswers = {};
    this.stepHistory = [];
    this.setText(this.savedFilter);
    this.at = this.savedAt;
    this.input.focus();
    cx.notify();
  }

  /** Shows the entry's prompt the history ends on: a typed one with `draft`, a picked one with nothing highlighted. */
  showStep(cx, draft = "") {
    this.choiceAt = -1;
    this.setText(draft);
    if (this.choices()) {
      this.input.blur();
      this.handle.focus();
    } else this.input.focus();
    cx.notify();
  }

  /** One step back, what was typed there kept; from the first one to the list, from the list out. */
  back(cx) {
    this.turn++; // a probe still running is for a step no longer waiting on it
    if (!this.running) this.busy = false;
    if (!this.entry) return this.close();
    if (this.stepHistory.length < 2) return this.showList(cx);
    this.stepHistory.pop();
    const { id } = this.step();
    const draft = this.stepAnswers[id];
    // The answers from this step on are asked again.
    for (const prompt of this.entry.prompts.slice(this.stepHistory.at(-1))) delete this.stepAnswers[prompt.id];
    this.showStep(cx, draft);
  }

  start(entry, cx) {
    if (!MODES.includes(entry.mode)) return notify({ title: entry.name, body: `unknown mode '${entry.mode}' from herdr-commands`, level: "error" });
    this.savedFilter = this.text;
    this.savedAt = this.at;
    this.entry = entry;
    this.answers = [];
    this.stepAnswers = {};
    this.stepHistory = [];
    this.setText("");
    if (entry.mode === "no-args") return this.run(["--args", ""], cx);
    if (entry.mode === "steps") return this.advanceSteps(0, cx);
    cx.notify();
  }

  /**
   * Goes to the first prompt from `from` on that isn't skipped, or runs the command when none is left. A
   * probe that fails says why and leaves the step before it showing.
   */
  advanceSteps(from, cx) {
    const entry = this.entry;
    const turn = ++this.turn;
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const { prompts, args } = entry;
      const steps = JSON.stringify({ prompts, args });
      for (let i = from; i < prompts.length; i++) {
        delete this.stepAnswers[prompts[i].id];
        if (prompts[i].skipIf) {
          let skip;
          let failure;
          try {
            const r = await exec(this.bin, ["probe", "--command", entry.command, "--steps", steps, "--step", String(i), "--answers", JSON.stringify(this.stepAnswers)]);
            if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "herdr-commands probe failed");
            skip = JSON.parse(r.stdout).skip;
          } catch (error) {
            failure = String(error?.message ?? error);
          }
          if (turn !== this.turn) return;
          if (failure !== undefined) {
            this.busy = false;
            notify({ title: entry.name, body: failure, level: "error" });
            if (!this.stepHistory.length) this.showList(cx);
            return cx.notify();
          }
          if (skip) continue;
        }
        this.busy = false;
        this.stepHistory.push(i);
        return this.showStep(cx);
      }
      this.run(["--steps", steps, "--answers", JSON.stringify(this.stepAnswers)], cx);
    });
  }

  /** The step showing is answered. */
  answer(value, cx) {
    this.stepAnswers[this.step().id] = value;
    this.advanceSteps(this.stepHistory.at(-1) + 1, cx);
  }

  /** Picks choice i of the step showing; -1, nothing highlighted, picks nothing. */
  choose(i, cx) {
    if (this.busy || i < 0) return;
    this.choiceAt = i;
    this.answer(this.choices()[i], cx);
  }

  submit(cx) {
    if (this.busy || this.choices()) return;
    if (!this.entry) {
      const entry = this.shown()[this.at];
      if (entry) this.start(entry, cx);
      return;
    }
    const typed = this.input.value();
    if (this.entry.mode === "steps") {
      if (this.step() && typed.trim()) this.answer(typed, cx);
      return;
    }
    if (this.entry.mode === "ask") {
      if (!typed.trim()) return; // every answer is needed
      if (this.answers.length + 1 < this.entry.questions.length) {
        this.answers.push(typed);
        this.setText("");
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
    this.busy = this.running = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(this.bin, ["run", ...target, "--folder", f?.cwd || home(), "--name", e.name, "--command", e.command, ...extra]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "herdr-commands run failed");
        this.close();
      } catch (error) {
        this.busy = this.running = false;
        // Nothing was asked, so there's no step to stay on.
        if (this.entry === e && (e.mode === "no-args" || (e.mode === "steps" && !this.stepHistory.length))) this.showList(cx);
        notify({ title: e.name, body: String(error?.message ?? error), level: "error" });
        cx.notify();
      }
    });
  }

  key(e, cx) {
    if (e.key === "escape") {
      this.back(cx);
      return cx.stop_propagation(); // or Herdr closes the dialog too
    }
    const choices = this.choices();
    if (this.entry && !choices) return; // the input's
    if (e.key === "enter") {
      // One still held is the enter that got here.
      if (!e.is_held) choices ? this.choose(this.choiceAt, cx) : this.submit(cx);
    } else if (e.key === "down" || e.key === "up") {
      const n = choices ? choices.length : this.shown().length;
      const at = choices ? this.choiceAt : this.at;
      // From -1, nothing highlighted: down is the first, up the last.
      const next = e.key === "down" ? (at + 1) % n : at < 1 ? n - 1 : at - 1;
      if (choices) this.choiceAt = this.busy ? at : next;
      else if (n) this.at = next;
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  /** A row of either list, the command's or a step's; a click picks it. */
  row(t, id, on, height, pick) {
    const omarchy = shared("layout") === "omarchy";
    return v_flex()
      .id(id)
      .flex_none()
      .h(height)
      .px(10)
      .justify_center()
      .rounded(omarchy ? 0 : 7)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => pick(cx));
  }

  /** Rows that scroll, taking the room that's left. */
  list(id, rows) {
    return div()
      .relative()
      .flex_1()
      .min_h(0)
      .child(v_flex().id(id).size_full().overflow_y_scroll().children(rows))
      .child(Scrollbar.vertical(id).absolute().inset_0());
  }

  commandRows(t) {
    const rows = this.shown().map((e, i) =>
      this.row(t, `command-${i}`, i === this.at, 44, (cx) => { this.at = i; this.submit(cx); })
        .child(div().truncate().text_color(t.foreground).child(e.name))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(e.description)));
    return rows.length ? rows : [div().p(10).text_color(t.dim).child("Nothing matches.")];
  }

  choiceRows(t) {
    return this.choices().map((choice, i) =>
      this.row(t, `choice-${i}`, i === this.choiceAt, 32, (cx) => this.choose(i, cx))
        .child(div().truncate().text_color(t.foreground).child(choice)));
  }

  /** The steps answered before the one showing, `Label: answer` each. */
  answered(t) {
    return this.stepHistory.slice(0, -1).map((i) => {
      const { id, ask, choose } = this.entry.prompts[i];
      return div().truncate().text_color(t.dim).child(`${ask ?? choose}: ${this.stepAnswers[id]}`);
    });
  }

  render() {
    const t = theme();
    const omarchy = shared("layout") === "omarchy";
    const asking = this.entry;
    const loaded = this.entries !== undefined && !this.error;
    const typing = loaded && !this.choices() && (asking?.mode !== "steps" || Boolean(this.step()));
    const status = this.running ? "running…" : this.busy ? "checking…" : !asking && this.entries ? `${this.shown().length}/${this.entries.length}` : "";
    return framed(v_flex(), t, omarchy)
      .id("commands")
      .key_context("Commands")
      .on_action("commands_escape", (_e, cx) => this.back(cx))
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(omarchy ? 12 : 16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(h_flex().child(div().flex_1().font_semibold().text_color(t.foreground).child(asking ? asking.name : "My commands")).child(div().text_size(11).text_color(t.dim).child(status)))
      .when(this.entries === undefined, (el) => el.child(div().text_color(t.muted).child("…")))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .children(asking ? this.answered(t) : [])
      .when(Boolean(asking), (el) => el.child(div().text_color(t.muted).child(this.prompt())))
      .when(typing, (el) =>
        el.child(Input.new(this.input).h(32).px(10).items_center().rounded(omarchy ? 0 : 6).border(1).border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground)),
      )
      .when(!asking && loaded, (el) => el.child(this.list("commands-list", this.commandRows(t))))
      .when(Boolean(this.choices()), (el) => el.child(this.list("choices-list", this.choiceRows(t))))
      .when(Boolean(asking) && !this.choices(), (el) => el.child(div().flex_1()))
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child(this.footer()));
  }
}
