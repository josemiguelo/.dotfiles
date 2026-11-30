import { program } from "loadout";
import { brewCaskInstaller } from "../homebrew/brew-installers.loadout.ts";

export const obs = program("obs", {
  description: "OBS Studio -- screen recording/streaming",
  canWait: "a big app download; nothing in setup needs it",
  installWith: [brewCaskInstaller],
});
