import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const app = createApp({ config });

app.listen(config.PORT, () => {
  process.stdout.write(`glasswing gateway on http://127.0.0.1:${config.PORT} (${config.STELLAR_NETWORK})\n`);
});
