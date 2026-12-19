import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { DemoGateway } from "./demoService.js";

const config = loadConfig();
const demo = new DemoGateway(config);
const app = createApp({ config, demo });

app.listen(config.PORT, () => {
  process.stdout.write(`glasswing gateway on http://127.0.0.1:${config.PORT} (${config.STELLAR_NETWORK})\n`);
  process.stdout.write(`demo channel ${demo.channelAddress}: scripted tokens, simulated settlement\n`);
});
