import { runHqAgent } from "#home-session";

if (import.meta.main) process.exit(await runHqAgent(process.argv.slice(2)));
