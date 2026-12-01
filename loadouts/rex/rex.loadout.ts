// Rex: the terminal and multiplexer beside kitty and tmux. The app is a beta
// downloaded by hand, so nothing installs it; its config is in home/
// (~/.config/rex/init.lua).
import { script } from "loadout";

export const rexTerminfo = script("rex-terminfo", {
  description: "Rex's terminal type and its ssh guard",
  module: () => import("./.loadout/terminfo.ts"),
  canWait: "Rex is installed by hand, and nothing else needs it",
});
