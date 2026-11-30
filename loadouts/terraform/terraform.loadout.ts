import { program } from "loadout";
import { brewTap } from "../homebrew/brew-installers.loadout.ts";

// HashiCorp pulled terraform from homebrew-core over licensing (BSL); it
// ships only from their own tap now.
export const terraform = program("terraform", {
  description: "HashiCorp Terraform",
  installWith: [brewTap({ tap: "hashicorp/tap" })],
});
