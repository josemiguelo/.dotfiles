import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const scrcpy = program("scrcpy", {
  description: "scrcpy Android screen mirroring",
  canWait: "a large Homebrew install; nothing in setup needs it",
  installWith: [brewInstaller],
});
