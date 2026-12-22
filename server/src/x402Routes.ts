/** x402 HTTP routes: 402 quote, paid stream, and saved wallet limits view. */

import type { Express, Request, Response } from "express";

import { parseBearer, type AuthService } from "./auth.js";
import { parseBillingMode } from "./billingMode.js";
import { ChannelBusyError } from "./demoService.js";
import { runMeteredStream } from "./demoStream.js";
import { SettlementFailedError } from "./itemSale.js";
import { ModelFailedError } from "./modelSource.js";
import { sendError } from "./routes.js";
import {
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  SpendControlError,
} from "./x402/types.js";
import type { X402StreamService } from "./x402/service.js";

function presetIdFrom(req: Request): string {
  return typeof req.query.presetId === "string" ? req.query.presetId : "";
}

function proofErrorStatus(error: SpendControlError): number {
  return error.code === "payment_proof_invalid" ||
    error.code === "challenge_invalid" ||
    error.code === "malformed_requirement"
    ? 400
    : 402;
}

function sendPaymentError(res: Response, error: SpendControlError, service: X402StreamService): void {
  const status = proofErrorStatus(error);
  res.status(status).set(PAYMENT_RESPONSE_HEADER, service.failureHeader(error));
  res.json({ code: error.code, message: error.message, details: error.details });
}

function sendSettlementError(res: Response, error: unknown): boolean {
  if (error instanceof ChannelBusyError) {
    sendError(res, 409, "channel_busy", error.message);
    return true;
  }
  if (error instanceof SettlementFailedError) {
    sendError(res, 502, "settlement_failed", error.message);
    return true;
  }
  return false;
}

function itemHandler(service: X402StreamService) {
  return async (req: Request, res: Response): Promise<void> => {
    const itemId = typeof req.query.itemId === "string" ? req.query.itemId : "";
    if (!service.paywall.hasItem(itemId)) {
      sendError(res, 400, "invalid_item", "Pick an item from GET /api/x402/items.");
      return;
    }
    const header = req.header(PAYMENT_SIGNATURE_HEADER);
    if (!header) {
      const paymentRequired = service.paywall.challenge(itemId);
      res.status(402).set(PAYMENT_REQUIRED_HEADER, service.paymentRequiredHeader(paymentRequired)).json({
        code: "payment_required",
        message: "Send PAYMENT-SIGNATURE with a signed stellar-channel-open payload for this item.",
      });
      return;
    }
    try {
      const purchase = await service.paywall.buy(itemId, header);
      res
        .status(200)
        .set(
          PAYMENT_RESPONSE_HEADER,
          service.successHeader(
            purchase.receipt.walletAddress,
            purchase.receipt.settlement,
            purchase.receipt,
          ),
        )
        .set("Content-Type", purchase.item.mimeType)
        .send(purchase.content);
    } catch (error) {
      if (sendSettlementError(res, error)) return;
      if (error instanceof SpendControlError) {
        sendPaymentError(res, error, service);
        return;
      }
      throw error;
    }
  };
}

export function registerX402Routes(
  app: Express,
  service: X402StreamService,
  auth?: AuthService,
): void {
  app.get("/api/x402/items", (_req: Request, res: Response) => {
    res.json(service.paywall.info());
  });

  app.get("/api/x402/item", itemHandler(service));

  app.get("/api/x402/stream", async (req: Request, res: Response) => {
    const presetId = presetIdFrom(req);
    if (!service.hasPreset(presetId)) {
      sendError(res, 400, "invalid_preset", "Pick a preset from GET /api/demo.");
      return;
    }
    const billingMode = parseBillingMode(req.query.billingMode);
    if (!billingMode) {
      sendError(res, 400, "invalid_billing_mode", "Use billingMode=token or billingMode=second.");
      return;
    }
    const header = req.header(PAYMENT_SIGNATURE_HEADER);
    if (!header) {
      const paymentRequired = service.challenge(presetId, billingMode);
      res.status(402).set(PAYMENT_REQUIRED_HEADER, service.paymentRequiredHeader(paymentRequired)).json({
        code: "payment_required",
        message: "Send PAYMENT-SIGNATURE with a signed stellar-channel-open payload.",
      });
      return;
    }
    try {
      const started = await service.openPaidStream(presetId, header, {
        requireHeartbeat: req.query.heartbeat === "1",
      });
      await runMeteredStream(req, res, started.stream, started.challenge, {
        closeHeader: (receipt) => service.successHeader(started.walletAddress, receipt.receipt.settlement),
      });
    } catch (error) {
      if (sendSettlementError(res, error)) return;
      if (error instanceof ModelFailedError) {
        sendError(res, 502, "model_failed", error.message);
        return;
      }
      if (error instanceof SpendControlError) {
        sendPaymentError(res, error, service);
        return;
      }
      throw error;
    }
  });

  app.get("/api/x402/wallet", (req: Request, res: Response) => {
    const view = service.walletView();
    const token = parseBearer(req.header("authorization"));
    const session = token && auth ? auth.sessionFromToken(token) : null;
    if (!session) {
      res.json(view);
      return;
    }
    res.json({
      ...view,
      policy: { ...view.policy, owner: session.address },
      identity: {
        address: session.address,
        walletName: session.walletName,
        expiresAt: session.expiresAt,
      },
    });
  });
}
