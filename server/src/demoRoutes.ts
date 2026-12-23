import type { Express, Request, Response } from "express";

import { parseBillingMode } from "./billingMode.js";
import { ChannelBusyError, type DemoGateway } from "./demoService.js";
import { runMeteredStream } from "./demoStream.js";
import { SettlementFailedError } from "./itemSale.js";
import { ModelFailedError } from "./modelSource.js";
import { sendError } from "./routes.js";
import { StreamRequestError, streamRequestStatus } from "./streamRequest.js";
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
  return async (req: Request, res: Response): Promise<void> => {
    const id = idParam(req, res);
    if (id === null) return;
    const event = await service.finalize(id);
    if (!event) {
      sendError(res, 404, "session_not_found", "No session with that id.");
      return;
    }
    res.json({ receipt: event.receipt });
  };
}

function itemProofHandler(service: X402StreamService) {
  return (req: Request, res: Response): void => {
    const body = req.body as { itemId?: unknown; paymentId?: unknown } | undefined;
    const itemId = typeof body?.itemId === "string" ? body.itemId : "";
    const paymentId = typeof body?.paymentId === "string" ? body.paymentId : "";
    if (!service.paywall.hasItem(itemId)) {
      sendError(res, 400, "invalid_item", "Pick an item from GET /api/x402/items.");
      return;
    }
    try {
      const paymentSignature = service.paywall.signDemoItem(itemId, paymentId);
      res.json({ paymentSignature });
    } catch (error) {
      if (error instanceof SpendControlError) {
        res.status(400).json({ code: error.code, message: error.message, details: error.details });
        return;
      }
      throw error;
    }
  };
}

export function registerDemoRoutes(app: Express, demo: DemoGateway, x402: X402StreamService): void {
  app.get("/api/demo", (_req: Request, res: Response) => {
    res.json(demo.info());
  });
  app.get("/api/demo/stream", async (req: Request, res: Response) => {
    const presetId = typeof req.query.presetId === "string" ? req.query.presetId : "";
    const billingMode = parseBillingMode(req.query.billingMode);
    if (!billingMode) {
      sendError(res, 400, "invalid_billing_mode", "Use billingMode=token or billingMode=second.");
      return;
    }
    try {
      const requireHeartbeat = req.query.heartbeat === "1";
      const prompt = typeof req.query.prompt === "string" ? req.query.prompt : undefined;
      const started = await x402.openDemoStream(presetId, billingMode, { requireHeartbeat, prompt });
      if (!started) {
        sendError(res, 400, "invalid_preset", "Pick a preset from GET /api/demo.");
        return;
      }
      await runMeteredStream(req, res, started.stream, started.challenge);
    } catch (error) {
      if (error instanceof StreamRequestError) {
        sendError(res, streamRequestStatus(error.code), error.code, error.message);
        return;
      }
      if (error instanceof ChannelBusyError) {
        sendError(res, 409, "channel_busy", error.message);
        return;
      }
      if (error instanceof ModelFailedError) {
        sendError(res, 502, "model_failed", error.message);
        return;
      }
      if (error instanceof SpendControlError) {
        res.status(402).json({ code: error.code, message: error.message, details: error.details });
        return;
      }
      throw error;
    }
  });
  app.post("/api/demo/item-proof", itemProofHandler(x402));
  app.post("/api/demo/item", async (req: Request, res: Response) => {
    const body = req.body as { itemId?: unknown } | undefined;
    const itemId = typeof body?.itemId === "string" ? body.itemId : "";
    try {
      const purchase = await x402.paywall.buyDemo(itemId);
      if (!purchase) {
        sendError(res, 400, "invalid_item", "Pick an item from GET /api/x402/items.");
        return;
      }
      res.json({ purchase });
    } catch (error) {
      if (error instanceof ChannelBusyError) {
        sendError(res, 409, "channel_busy", error.message);
        return;
      }
      if (error instanceof SettlementFailedError) {
        sendError(res, 502, "settlement_failed", error.message);
        return;
      }
      if (error instanceof SpendControlError) {
        res.status(402).json({ code: error.code, message: error.message, details: error.details });
        return;
      }
      throw error;
    }
  });
  app.get("/api/sessions/:id", sessionHandler(demo));
  app.post("/api/sessions/:id/heartbeat", (req: Request, res: Response) => {
    const id = idParam(req, res);
    if (id === null) return;
    if (!demo.heartbeat(id)) {
      sendError(res, 404, "session_not_found", "No live heartbeat session with that id.");
      return;
    }
    res.status(204).end();
  });
  app.post("/api/sessions/:id/settle", settleHandler(x402));
}
