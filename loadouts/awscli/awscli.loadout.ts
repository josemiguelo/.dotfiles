import { brewInstaller, program } from "loadout";

export const awscli = program("awscli", { canWait: "a large Homebrew install; nothing in setup needs it", installWith: [brewInstaller] });
