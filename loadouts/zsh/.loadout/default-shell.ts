// Login shell for the current user: the zsh the package manager installed.
// usermod rather than chsh so it never prompts for a password (loadout runs
// this under captured output and asks for sudo itself). PATH may reach that zsh
// through a link (Arch's /usr/sbin is /usr/bin), so paths are compared with
// their links followed, and the one set is the one /etc/shells lists.
import { realpathSync } from "node:fs";
import { $, fail, read } from "loadout/script";

const ZSH = Bun.which("zsh") ?? fail("zsh is not installed");
const USER = process.env.USER ?? fail("USER isn't set");
const darwin = process.platform === "darwin";

/** Is path the zsh on PATH, links followed? No when nothing is there. */
function isZsh(path: string) {
  try {
    return realpathSync(path) === realpathSync(ZSH);
  } catch {
    return false;
  }
}

/** The user's login shell, from the directory service; "" when it can't say. */
async function currentShell() {
  if (darwin) {
    // "UserShell: /bin/zsh"
    const text = (await $`dscl . -read ${`/Users/${USER}`} UserShell`.quiet().nothrow()).stdout.toString();
    return text.split("\n")[0].trim().split(/\s+/)[1] ?? "";
  }
  const entry = (await $`getent passwd ${USER}`.quiet().nothrow()).stdout.toString().trim();
  return entry.split(":")[6] ?? "";
}

export const check = async () => isZsh(await currentShell());

export async function install() {
  if (await check()) return;
  const shells = (await read("/etc/shells")).split("\n").filter((l) => l.startsWith("/"));
  // The path as PATH has it when it's listed, else the listed one that leads to it.
  const shell = shells.includes(ZSH) ? ZSH : shells.find(isZsh);
  if (!shell) throw new Error(`${ZSH} is not listed in /etc/shells`);
  if (darwin) await $`sudo chsh -s ${shell} ${USER}`;
  else await $`sudo usermod -s ${shell} ${USER}`;
  console.log(`login shell set to ${shell}; takes effect on next login`);
}
