import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const awscli = program("awscli", { canWait: "a large Homebrew install; nothing in setup needs it", installWith: [brewInstaller] });
