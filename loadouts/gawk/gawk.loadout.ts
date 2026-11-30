// gawk: GNU's, for scripts written for it (macOS ships BSD tools).
import { program } from "loadout";
import { brewInstaller } from "#installers/brew";

export const gawk = program("gawk", { installWith: [brewInstaller] });
