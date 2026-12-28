// The scratch dialog's title bar: x closes the dialog (the shell keeps running). It also closes the
// dialog when the focused space is no longer the one it was opened for. The keyboard is the
// terminal's: this bar never takes it. `omarchy`: drawn like the title of a pane in the Omarchy layout.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { closeOverlay, focused, props, setShared, shared, theme } from "herdr";

export default class ScratchBar extends View {
  init() {
    this.overlay = props()?.overlay;
  }

  // However the dialog went (x, the key, its shell ended, ctrl-shift-w), the next key press opens
  // it again. Another space's dialog may already be the open one: that entry stays.
  close() {
    if (shared("scratch.window")?.id === this.overlay) setShared("scratch.window", null);
  }

  render() {
    // Each space has its own scratch shell, so the dialog goes when the space changes. A mod
    // re-renders when the focused space does.
    const space = focused()?.space;
    if (space && space !== props()?.space && !this.closing) {
      this.closing = true;
      closeOverlay(this.overlay);
    }
    const t = theme();
    const omarchy = props()?.omarchy;
    return h_flex()
      .id("scratch-bar")
      .size_full()
      .px(10)
      .items_center()
      .bg(omarchy ? t.background : t.raised)
      .when(omarchy, (el) => el.border_b(1).border_color(t.border))
      .text_size(omarchy ? 12 : 11)
      .text_color(omarchy ? t.foreground : t.dim)
      .child(div().flex_1().child("scratch"))
      .child(
        div()
          .id("close")
          .cursor_pointer()
          .on_click(() => closeOverlay(this.overlay))
          .child("x"),
      );
  }
}
