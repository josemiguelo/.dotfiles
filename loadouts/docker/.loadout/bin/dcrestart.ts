// dcrestart [service]: stop a compose service, start it again detached, then
// follow its logs; every service without one. docker-compose where it's
// installed, docker compose otherwise. Each step has the terminal (#terminal):
// a failing one ends it with that step's exit status, and Ctrl-C ends the
// logs, not this before them.
import { run } from "#terminal";

async function main(args: string[]) {
  const compose = Bun.which("docker-compose", { PATH: process.env.PATH ?? "" }) ? ["docker-compose"] : ["docker", "compose"];
  const service = args.slice(0, 1);
  for (const step of [["stop"], ["up", "-d"], ["logs", "-f"]]) {
    const code = await run([...compose, ...step, ...service]);
    if (code !== 0) return code;
  }
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
