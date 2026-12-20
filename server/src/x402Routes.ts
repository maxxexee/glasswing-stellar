/** x402 HTTP routes: 402 quote, paid stream, and saved wallet limits view. */

import type { Express, Request, Response } from "express";

import { runMeteredStream } from "./demoStream.js";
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

export function registerX402Routes(app: Express, service: X402StreamService): void {
  app.get("/api/x402/stream", async (req: Request, res: Response) => {
    const presetId = presetIdFrom(req);
    if (!service.hasPreset(presetId)) {
      sendError(res, 400, "invalid_preset", "Pick a preset from GET /api/demo.");
      return;
    }
    const header = req.header(PAYMENT_SIGNATURE_HEADER);
    if (!header) {
      const paymentRequired = service.challenge(presetId);
      res.status(402).set(PAYMENT_REQUIRED_HEADER, service.paymentRequiredHeader(paymentRequired)).json({
        code: "payment_required",
        message: "Send PAYMENT-SIGNATURE with a signed stellar-channel-open payload.",
      });
      return;
    }
    try {
      const started = service.openPaidStream(presetId, header);
      await runMeteredStream(req, res, started.stream, started.challenge);
    } catch (error) {
      if (error instanceof SpendControlError) {
        sendPaymentError(res, error, service);
        return;
      }
      throw error;
    }
  });

  app.get("/api/x402/wallet", (_req: Request, res: Response) => {
    res.json(service.walletView());
  });
}
