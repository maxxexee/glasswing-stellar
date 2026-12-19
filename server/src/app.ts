import express, { type ErrorRequestHandler, type Express, type Request, type Response } from "express";

import type { Config } from "./config.js";
import { registerDemoRoutes } from "./demoRoutes.js";
import { DemoGateway } from "./demoService.js";
import { registerRoutes, sendError } from "./routes.js";

type AppOptions = {
  config: Config;
  demo?: DemoGateway;
};

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const message = error instanceof Error ? error.message : "unknown error";
  process.stderr.write(`gateway error: ${message}\n`);
  sendError(res, 500, "internal_error", "The gateway failed to handle the request.");
};

export function createApp({ config, demo = new DemoGateway(config) }: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));
  registerRoutes(app, config, demo);
  registerDemoRoutes(app, demo);
  app.use((_req: Request, res: Response) => {
    sendError(res, 404, "not_found", "Unknown route.");
  });
  app.use(errorHandler);
  return app;
}
