import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const scrcpy = program("scrcpy", {
  description: "scrcpy Android screen mirroring",
  canWait: "a large Homebrew install; nothing in setup needs it",
  installWith: [brewInstaller],
});
