// ghostscript: ImageMagick shells out to `gs` to rasterize PDFs, which snacks.nvim's image preview needs.
import { brewInstaller, omarchyInstaller, program } from "loadout";

export const ghostscript = program("ghostscript", { installWith: [brewInstaller, omarchyInstaller] });
