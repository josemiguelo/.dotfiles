// The scratch window's title bar. A window doesn't take the keyboard and no command focuses a
// terminal inside one, so this bar takes it (like the built-in prompt does) and forwards each key
// to the terminal with terminal.send_key. Clicking the terminal focuses it directly, as usual.
// Drag by the bar; x closes the window (the shell keeps running). The app's chords are left to it:
// cmd- on macOS (cmd-shift-p, cmd-w...), ctrl-shift- on Linux (ctrl-shift-p, ctrl-shift-s...), so
// the key that opened the window closes it, and paste needs a click into the terminal first. It
// also closes the window when the focused space is no longer the one the window was opened for.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, focused, props, run, setShared, theme } from "herdr";

export default class ScratchBar extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    // The window opens after this mod does, and takes focus back from it once.
    cx.timer.after(250, () => this.handle.focus());
  }

  key(e, cx) {
    const m = e.modifiers ?? {};
    if (m.platform || (m.control && m.shift)) return;
    const terminal = props()?.terminal;
    const ch = e.key_char;
    // A character that types itself goes as it is; anything else by name with its modifiers.
    const printable = ch && ch.length === 1 && ch >= " " && ch !== "\u007f" && !m.control && !m.alt;
    let keys;
    if (printable) keys = ch === " " ? "space" : ch;
    else {
      const name = e.key === " " ? "space" : e.key;
      if (!name || ["shift", "control", "alt", "meta", "function", "capslock"].includes(name)) return;
      keys = [m.control && "ctrl", m.alt && "alt", m.shift && "shift", name].filter(Boolean).join("-");
    }
    run("terminal.send_key", { keys, terminal });
    cx.stop_propagation();
  }

  render() {
    // Each space has its own scratch shell, so the window goes when the space changes. A mod
    // re-renders when the focused space does.
    const space = focused()?.space;
    if (space && space !== props()?.space && !this.closing) {
      this.closing = true;
      setShared("scratch.window", null);
      closeOverlay(props().overlay);
    }
    const t = theme();
    return h_flex()
      .id("scratch-bar")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .px(10)
      .items_center()
      .bg(t.raised)
      .text_size(11)
      .text_color(t.dim)
      .child(div().flex_1().child("scratch"))
      .child(
        div()
          .id("close")
          .cursor_pointer()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(() => {
            setShared("scratch.window", null);
            closeOverlay(props().overlay);
          })
          .child("x"),
      );
  }
}
