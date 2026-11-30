// unixodbc: a library, not a tool; usql links against it.
import { program } from "loadout";
import { brewInstaller } from "../homebrew/brew-installers.loadout.ts";

// usql (a work repo's bootstrap-env.sh) links against it at a fixed path;
// without it usql dies with a dyld error.
export const unixodbc = program("unixodbc", { installWith: [brewInstaller] });
