// Links brew's workmux into ~/.local/bin/workmux so programs started by
// herdr-core (whose PATH has ~/.local/bin, not brew's bin) can run it.
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { dirname } from "node:path";
import { brewPrefix } from "#brew";

const HOME = process.env.HOME!;
const WORKMUX = `${await brewPrefix()}/bin/workmux`;
const LINK = `${HOME}/.local/bin/workmux`;

const linkStat = () => {
  try {
    return lstatSync(LINK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
};

export async function check() {
  const stat = linkStat();
  return Boolean(stat?.isSymbolicLink() && readlinkSync(LINK) === WORKMUX);
}

export async function install() {
  if (!existsSync(WORKMUX)) throw new Error(`workmux is missing: ${WORKMUX}`);
  mkdirSync(dirname(LINK), { recursive: true });
  const link = linkStat();
  if (link && !link.isSymbolicLink()) throw new Error(`refusing to replace non-symlink: ${LINK}`);
  if (link && readlinkSync(LINK) !== WORKMUX) rmSync(LINK);
  if (!linkStat()) symlinkSync(WORKMUX, LINK);
}
