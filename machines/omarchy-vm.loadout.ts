import { machine } from "loadout";
import type { Data } from "./data.ts";
import { sshKey } from "#tool/ssh/ssh";
import { omarchyProfile } from "#profile/omarchy";

// A libvirt VM for testing a new-machine setup end to end: plain Omarchy, no
// T2 hardware, plus the ssh key.
machine<Data>("omarchy-vm", {
  extends: [omarchyProfile],
  run: sshKey("id_ed25519"),
});
