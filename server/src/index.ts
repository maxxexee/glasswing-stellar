import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { DemoGateway } from "./demoService.js";

const envPath = resolve(process.cwd(), ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

const config = loadConfig();
const demo = new DemoGateway(config);
const app = createApp({ config, demo });

app.listen(config.PORT, () => {
  process.stdout.write(`glasswing gateway on http://127.0.0.1:${config.PORT} (${config.STELLAR_NETWORK})\n`);
  process.stdout.write(`channel ${demo.channelAddress}: settlement ${demo.settlementMode}\n`);
});
