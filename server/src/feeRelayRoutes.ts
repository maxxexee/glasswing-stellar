/** HTTP route for the optional Stellar fee-bump relay. */

import type { Express, Request, Response } from "express";

import type { FeeRelay } from "./feeRelay.js";
import { sendError } from "./routes.js";

function relayHandler(relay: FeeRelay | null) {
  return async (req: Request, res: Response): Promise<void> => {
    if (!relay) {
      sendError(
        res,
        503,
        "fee_relay_unconfigured",
        "Set FEE_BUMP_SECRET_KEY on a non-local network to enable the fee relay.",
      );
      return;
    }
    const body = req.body as { transaction?: unknown } | undefined;
    const transaction = typeof body?.transaction === "string" ? body.transaction.trim() : "";
    if (transaction === "") {
      sendError(res, 400, "invalid_transaction", "Send transaction as a base64 XDR string.");
      return;
    }
    try {
      const result = await relay.relay(transaction);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      const invalid = message.includes("Fee relay");
      if (invalid) {
        sendError(res, 400, "invalid_transaction", message);
        return;
      }
      process.stderr.write(`fee relay failed: ${message}\n`);
      sendError(res, 502, "fee_relay_failed", "The fee-bump transaction did not confirm.");
    }
  };
}

export function registerFeeRelayRoutes(app: Express, relay: FeeRelay | null): void {
  app.post("/api/relay/fee-bump", relayHandler(relay));
}
