import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

export const qemu = program("qemu", { canWait: "VMs: a large Homebrew install nothing in setup needs", installWith: [brewInstaller] });
