// coreutils: GNU's, for scripts written for it (macOS ships BSD tools).
import { brewInstaller, program } from "loadout";

export const coreutils = program("coreutils", { installWith: [brewInstaller] });
