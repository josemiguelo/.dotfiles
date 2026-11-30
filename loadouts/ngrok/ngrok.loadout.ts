import { custom, program } from "loadout";

export const ngrok = program("ngrok", {
  description: "ngrok tunnel",
  installWith: [custom({ module: () => import("./.loadout/install-ngrok.ts"), versionCommand: "ngrok version" })],
  searchPath: ["$HOME/.local/bin"],
});
