import type { Express, Request, Response } from "express";

import type { DemoGateway } from "./demoService.js";
import { runDemoStream } from "./demoStream.js";
import { sendError } from "./routes.js";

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

function settleHandler(demo: DemoGateway) {
  return (req: Request, res: Response): void => {
    const id = idParam(req, res);
    if (id === null) return;
    const event = demo.settle(id);
    if (!event) {
      sendError(res, 404, "session_not_found", "No session with that id.");
      return;
    }
    res.json({ receipt: event.receipt });
  };
}

export function registerDemoRoutes(app: Express, demo: DemoGateway): void {
  app.get("/api/demo", (_req: Request, res: Response) => {
    res.json(demo.info());
  });
  app.get("/api/demo/stream", async (req: Request, res: Response) => {
    const presetId = typeof req.query.presetId === "string" ? req.query.presetId : "";
    await runDemoStream(req, res, demo, presetId);
  });
  app.get("/api/sessions/:id", sessionHandler(demo));
  app.post("/api/sessions/:id/settle", settleHandler(demo));
}
