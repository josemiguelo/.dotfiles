import { brewInstaller, program } from "loadout";

export const qemu = program("qemu", { canWait: "VMs: a large Homebrew install nothing in setup needs", installWith: [brewInstaller] });
