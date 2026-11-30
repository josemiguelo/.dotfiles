// gnu-sed: GNU's, for scripts written for it (macOS ships BSD tools).
import { brewInstaller, program } from "loadout";

export const gnuSed = program("gnu-sed", { installWith: [brewInstaller] });
