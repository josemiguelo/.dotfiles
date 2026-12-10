// dcrestart [service]: stop a compose service, start it again detached, then
// follow its logs. docker-compose where it's installed, docker compose
// otherwise.
import { $ } from "bun";

const compose = Bun.which("docker-compose") ? ["docker-compose"] : ["docker", "compose"];
const service = process.argv.slice(2, 3);

await $`${compose} stop ${service}`;
await $`${compose} up -d ${service}`;
await $`${compose} logs -f ${service}`;
