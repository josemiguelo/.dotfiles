// The number behind the stock battery panel's charge limit toggle:
// `t2ChargeLimit({ limit: 90 })`. On or off is the toggle's alone; this never
// turns the limit on or off, so "off" isn't drift.
//
// The T2 SMC stops 5 points below the limit and resumes once the battery drops
// further (tested 2026-11-16 on the MacBookPro16,1: limit 85 stopped at 80 %,
// limit 90 at 85 %), so name the limit 5 above the level you want.
//
// The toggle is UPower's: it writes BAT0's charge_control_end_threshold
// (t2smc's, kept by the SMC across reboots as CHLS) and remembers only on or
// off. At its start it takes the number from that file, or, when that says 100
// (no limit), from the udev property CHARGE_LIMIT, 80 by default. So the number
// goes in a hwdb override, and, when it changes while a limit is on, in the
// live file too. "_" is the start threshold, which the T2 doesn't have.
//
// t2-smc-control's t2-charge-limit.service would write its own number at every
// boot, undoing the toggle's "off": it runs only when /etc/t2-charge-limit.conf
// exists, which this script wrote until 2026-12-14 and now removes.
//
// t2-smc-gaugingd still lifts the limit for a calibration charge now and then
// (t2smc's battery_charge_limit_suspended); that leaves the limit as it was.
import { existsSync } from "node:fs";
import { $, readTrimmed, sudoWrite } from "loadout/script";
import type { Options } from "./charge-limit.rules.ts";

const BATTERY = "/sys/class/power_supply/BAT0";
const LIVE = `${BATTERY}/charge_control_end_threshold`;
const HWDB = "/etc/udev/hwdb.d/61-battery-local.hwdb";
const OLD_CONF = "/etc/t2-charge-limit.conf";
const property = (limit: number) => `_,${limit}`;
const hwdbText = (limit: number) => `# The charge limit UPower's toggle turns on (the owner's dotfiles:\n# t2-charge-limit). The T2 SMC stops charging 5 points below it.\nbattery:BAT0:*:dmi:*\n CHARGE_LIMIT=${property(limit)}\n`;

async function numberSet(limit: number) {
  if ((await readTrimmed(HWDB)) !== hwdbText(limit).trim()) return false;
  // What udev has for the battery now, which is what UPower reads.
  return (await $`udevadm info --query=property --property=CHARGE_LIMIT --value ${BATTERY}`.text()).trim() === property(limit);
}

export async function check({ limit }: Options) {
  return !existsSync(OLD_CONF) && (await numberSet(limit));
}

export async function install(options: Options) {
  const { limit } = options;
  const live = Number(await readTrimmed(LIVE));
  if (!live) throw new Error(`${LIVE} isn't there: is t2smc loaded?`);
  if (existsSync(OLD_CONF)) await $`sudo rm -f ${OLD_CONF}`;
  if (!(await numberSet(limit))) {
    await sudoWrite(HWDB, hwdbText(limit));
    // --usr, as pacman's hook does: a hwdb.bin in /etc would hide its updates.
    await $`sudo systemd-hwdb --usr update`;
    await $`sudo udevadm trigger --settle --action=change ${BATTERY}`;
    // A limit that's on moves to the new number; off (100) stays off. In place:
    // a sysfs attribute can't be replaced the way sudoWrite does (install).
    if (live < 100 && live !== limit) await $`sudo sh -c ${'echo "$1" > "$2"'} sh ${String(limit)} ${LIVE}`;
    // UPower reads the number only when it starts.
    await $`sudo systemctl restart upower.service`;
  }
  if (!(await check(options))) throw new Error(`udev doesn't give BAT0 CHARGE_LIMIT=${property(limit)} after install`);
}
