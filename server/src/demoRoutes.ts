import type { Express, Request, Response } from "express";

import type { DemoGateway } from "./demoService.js";
import { runMeteredStream } from "./demoStream.js";
import { sendError } from "./routes.js";
import { SpendControlError } from "./x402/types.js";
import type { X402StreamService } from "./x402/service.js";

function idParam(req: Request, res: Response): string | null {
  const id = req.params.id;
  if (typeof id !== "string" || id === "") {
    sendError(res, 400, "bad_session", "Session id is required.");
    return null;
  }
  return id;
}

function sessionHandler(demo: DemoGateway) {
  return (req: Request, res: Response): void => {
    const id = idParam(req, res);
    if (id === null) return;
    const session = demo.sessionView(id);
    if (!session) {
      sendError(res, 404, "session_not_found", "No session with that id.");
      return;
    }
    res.json({ session });
  };
}

function settleHandler(service: X402StreamService) {
  return (req: Request, res: Response): void => {
    const id = idParam(req, res);
    if (id === null) return;
    const event = service.finalize(id);
    if (!event) {
      sendError(res, 404, "session_not_found", "No session with that id.");
      return;
    }
    res.json({ receipt: event.receipt });
  };
}

export function registerDemoRoutes(app: Express, demo: DemoGateway, x402: X402StreamService): void {
  app.get("/api/demo", (_req: Request, res: Response) => {
    res.json(demo.info());
  });
  app.get("/api/demo/stream", async (req: Request, res: Response) => {
    const presetId = typeof req.query.presetId === "string" ? req.query.presetId : "";
    try {
      const started = x402.openDemoStream(presetId);
      if (!started) {
        sendError(res, 400, "invalid_preset", "Pick a preset from GET /api/demo.");
        return;
      }
      await runMeteredStream(req, res, started.stream, started.challenge);
    } catch (error) {
      if (error instanceof SpendControlError) {
        res.status(402).json({ code: error.code, message: error.message, details: error.details });
        return;
      }
      throw error;
    }
  });
  app.get("/api/sessions/:id", sessionHandler(demo));
  app.post("/api/sessions/:id/settle", settleHandler(x402));
}
