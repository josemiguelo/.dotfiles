// The two pacman repos Rex comes from on Omarchy: Superlogical's [rex] (the
// server and its CLI, the preview channel until a stable release exists) and
// rex-rune's [rex-linux] (the unofficial Linux client,
// github.com/shuv1337/rex-rune), each signed with the key beside this script.
// Each is a file in /etc/pacman.d included from /etc/pacman.conf, as Rex's own
// install script writes it, so running that script too changes nothing.
// `omarchy refresh pacman` and channel switches rewrite pacman.conf without the
// Includes; the pre-refresh-pacman hook (~/.config/omarchy/hooks/
// pre-refresh-pacman.d/rex, which runs rex-pacman-hook) puts them back. A repo
// already configured is left as it is (another channel, say), and so is its
// file when only the Include is missing: install adds the Include, as the hook
// does.
//
// check: both repos configured (pacman-conf follows Includes), their package
// lists downloaded, their keys trusted.
// install: whichever of those is missing. Omarchy refuses pacman -Syu outside
// `omarchy update`, so only these repos' lists are refreshed, through a pacman
// config naming nothing else, for `omarchy pkg add` to find the packages.
//
// REX_PACMAN_ETC and REX_PACMAN_SYNC move /etc and pacman's sync folder, for the test.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { $ } from "loadout/script";

const ETC = process.env.REX_PACMAN_ETC || "/etc";
const SYNC = process.env.REX_PACMAN_SYNC || "/var/lib/pacman/sync";

const REPOS = [
  {
    name: "rex",
    file: "rex.conf",
    server: "https://pkgs.superlogical.com/rex/arch/preview/$arch",
    key: "rex.asc",
    fpr: "E28636AC71905C6DDE40C1EDFAA6B80F641307A7",
  },
  {
    name: "rex-linux",
    file: "rex-rune.conf",
    server: "https://pkg.shuv.dev/arch/$arch",
    key: "rex-rune.asc",
    fpr: "4BC4B85F4AF37FA0D834B0B52B192F3817340BAB",
  },
];
type Repo = (typeof REPOS)[number];

const lines = async (command: ReturnType<typeof $>) => (await command.quiet().nothrow()).stdout.toString().split("\n");

const include = (repo: Repo) => `Include = ${ETC}/pacman.d/${repo.file}`;

const configured = async (repo: Repo) => (await lines($`pacman-conf --repo-list`)).includes(repo.name);

const synced = (repo: Repo) => existsSync(`${SYNC}/${repo.name}.db`);

// pacman-key lists the key unprivileged; trusted means full or ultimate validity.
const trusted = async (repo: Repo) =>
  (await lines($`pacman-key --list-keys ${repo.fpr}`)).some((l) => /^uid +\[ *(full|ultimate) *\]/.test(l));

async function ready(repo: Repo) {
  return (await configured(repo)) && synced(repo) && (await trusted(repo));
}

export async function check() {
  for (const repo of REPOS) if (!(await ready(repo))) return false;
  return true;
}

/** Downloads only these repos' package lists: pacman's [options], then their files. */
async function refresh() {
  const options: string[] = [];
  let inOptions = false;
  for (const line of await lines($`pacman-conf`)) {
    if (line.startsWith("[")) inOptions = line === "[options]";
    if (inOptions) options.push(line);
  }
  if (!options.includes("[options]")) throw new Error("pacman-conf printed no [options]");
  const dir = mkdtempSync(`${tmpdir()}/rex-repos-`);
  try {
    writeFileSync(`${dir}/pacman.conf`, [...options, ...REPOS.map(include), ""].join("\n"));
    await $`sudo pacman -Sy --config ${dir}/pacman.conf`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function install() {
  for (const repo of REPOS) {
    if (!(await trusted(repo))) {
      await $`sudo pacman-key --add ${import.meta.dir}/${repo.key}`;
      await $`sudo pacman-key --lsign-key ${repo.fpr}`;
    }
    if (!(await configured(repo))) {
      if (!existsSync(`${ETC}/pacman.d/${repo.file}`)) {
        const section = `[${repo.name}]\nSigLevel = Required DatabaseRequired\nServer = ${repo.server}\n`;
        await $`sudo tee ${ETC}/pacman.d/${repo.file} < ${Buffer.from(section)}`.quiet();
      }
      if (!(await lines($`cat ${ETC}/pacman.conf`)).includes(include(repo))) {
        await $`sudo tee -a ${ETC}/pacman.conf < ${Buffer.from(`${include(repo)}\n`)}`.quiet();
      }
    }
  }
  if (!REPOS.every(synced)) await refresh();
  for (const repo of REPOS) {
    if (!(await configured(repo))) throw new Error(`pacman doesn't list [${repo.name}] after install`);
    if (!synced(repo)) throw new Error(`no package list for [${repo.name}] after install`);
    if (!(await trusted(repo))) throw new Error(`pacman doesn't trust ${repo.fpr} after install`);
  }
}
