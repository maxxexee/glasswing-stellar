import express, { type ErrorRequestHandler, type Express, type Request, type Response } from "express";

import type { Config } from "./config.js";
import { registerDemoRoutes } from "./demoRoutes.js";
import { DemoGateway } from "./demoService.js";
import { registerRoutes, sendError } from "./routes.js";
import { registerX402Routes } from "./x402Routes.js";
import { X402StreamService } from "./x402/service.js";

type AppOptions = {
  config: Config;
  demo?: DemoGateway;
  x402?: X402StreamService;
};

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const message = error instanceof Error ? error.message : "unknown error";
  process.stderr.write(`gateway error: ${message}\n`);
  sendError(res, 500, "internal_error", "The gateway failed to handle the request.");
};

const ALLOWED_ORIGINS = new Set([
  "https://glasswing.run",
  "https://www.glasswing.run",
  "https://glasswing-stellar.brimble.app",
  "http://127.0.0.1:5173",
  "http://localhost:5173",
]);

const corsMiddleware = (req: Request, res: Response, next: () => void): void => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,PAYMENT-SIGNATURE");
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
};

export function createApp({ config, demo, x402 }: AppOptions): Express {
  const gateway = demo ?? new DemoGateway(config);
  const limits = x402 ?? new X402StreamService(config, gateway);
  const app = express();
  app.disable("x-powered-by");
  app.use(corsMiddleware);
  app.use(express.json({ limit: "64kb" }));
  registerRoutes(app, config, gateway);
  registerDemoRoutes(app, gateway, limits);
  registerX402Routes(app, limits);
  app.use((_req: Request, res: Response) => {
    sendError(res, 404, "not_found", "Unknown route.");
  });
  app.use(errorHandler);
  return app;
}
