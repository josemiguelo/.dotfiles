// gawk: GNU's, for scripts written for it (macOS ships BSD tools).
import { brewInstaller, program } from "loadout";

export const gawk = program("gawk", { installWith: [brewInstaller] });
