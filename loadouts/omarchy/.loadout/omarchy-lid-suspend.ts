// Closing the lid suspends on external power too, as before Omarchy 4.6. 4.6's
// omarchy-settings ships /etc/systemd/logind.conf.d/30-lid-external-power.conf
// (HandleLidSwitchExternalPower=ignore: on power the lid only locks, so a
// docked laptop isn't suspended whenever its display re-enumerates). The
// override is ../root/etc/systemd/logind.conf.d/40-lid-suspend-on-power.conf,
// which loadout applies (as a / config) before this runs; this reloads logind,
// which re-reads its configuration without ending any session (never a
// restart, which would). The check reads what logind is using.
import { existsSync } from "node:fs";
import { $ } from "loadout/script";

const CONF = "/etc/systemd/logind.conf.d/40-lid-suspend-on-power.conf";

async function lidOnPower() {
  const out = await $`busctl get-property org.freedesktop.login1 /org/freedesktop/login1 org.freedesktop.login1.Manager HandleLidSwitchExternalPower`.quiet().text();
  return out.trim(); // s "suspend"
}

export const check = async () => existsSync(CONF) && (await lidOnPower()) === 's "suspend"';

export async function install() {
  if (!existsSync(CONF)) throw new Error(`${CONF} isn't there: loadout config apply /omarchy writes it`);
  await $`sudo systemctl reload systemd-logind`;
  if (!(await check())) throw new Error(`logind's HandleLidSwitchExternalPower is ${await lidOnPower()}, not "suspend", after a reload`);
}
