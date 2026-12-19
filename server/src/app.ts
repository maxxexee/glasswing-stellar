import express, { type Express, type Request, type Response } from "express";

import type { Config } from "./config.js";
import { registerRoutes, sendError } from "./routes.js";
import { emptyVaultQuery, type VaultQuery } from "./store.js";

type AppOptions = {
  config: Config;
  vaults?: VaultQuery;
};

export function createApp({ config, vaults = emptyVaultQuery }: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));
  registerRoutes(app, config, vaults);
  app.use((_req: Request, res: Response) => {
    sendError(res, 404, "not_found", "Unknown route.");
  });
  return app;
}
