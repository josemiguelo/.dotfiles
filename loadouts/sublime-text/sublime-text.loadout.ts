import { program } from "loadout";
import { omarchyInstaller } from "../omarchy/omarchy-installers.loadout.ts";

// Versions are build numbers (4192).
export const sublimeText = program("sublime-text", {
  description: "Sublime Text editor",
  installWith: [
    // pacman's version is "4.<build>", which the dotted regex reads whole.
    omarchyInstaller({ packageName: "sublime-text-4" }),
  ],
});
