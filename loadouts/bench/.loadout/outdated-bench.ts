// The bench-install updates source: is its repo behind GitHub? Silent when it
// isn't cloned. `update` fast-forwards it, or fails when it has commits of its
// own GitHub lacks beside new ones, then builds what came.
import { clonesBehind, fastForward } from "loadout/script";
import { checkout, install } from "./bench-install.ts";

const clone = async () => ({ name: "bench", dir: (await checkout()) ?? "" });

export const listOutdated = async () => clonesBehind([await clone()]);
export async function update() {
  await fastForward(await clone());
  await install();
}
