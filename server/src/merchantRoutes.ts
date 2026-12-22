/** Merchant records and the demo merchant chat route. */

import type { Express, NextFunction, Request, Response } from "express";

import type { MerchantRegistry, MerchantView } from "./merchantRegistry.js";
import { MerchantError } from "./merchantRegistry.js";
import { sendError } from "./routes.js";
import { SettlementFailedError } from "./itemSale.js";
import type { Paywall } from "./x402/paywall.js";
import { SpendControlError } from "./x402/types.js";

function merchantNotFound(res: Response): void {
  sendError(res, 404, "merchant_not_found", "No merchant with that id.");
}

function merchantHandler(registry: MerchantRegistry) {
  return (req: Request, res: Response): void => {
    const id = req.params.id;
    if (typeof id !== "string" || id === "") {
      merchantNotFound(res);
      return;
    }
    const merchant = registry.get(id);
    if (!merchant) {
      merchantNotFound(res);
      return;
    }
    res.json({ merchant });
  };
}

function registerHandler(registry: MerchantRegistry) {
  return (req: Request, res: Response): void => {
    const body = req.body as {
      name?: unknown;
      url?: unknown;
      payTo?: unknown;
      asset?: unknown;
      priceUsdc?: unknown;
      itemId?: unknown;
      description?: unknown;
      signature?: unknown;
    } | undefined;
    try {
      if (typeof body?.signature !== "string") {
        throw new MerchantError("invalid_merchant", "Merchant signature is required.", 400);
      }
      const merchant = registry.register({
        name: typeof body.name === "string" ? body.name : "",
        url: typeof body.url === "string" ? body.url : "",
        payTo: typeof body.payTo === "string" ? body.payTo : "",
        asset: typeof body.asset === "string" ? body.asset : "",
        priceUsdc: typeof body.priceUsdc === "string" ? body.priceUsdc : "",
        itemId: typeof body.itemId === "string" ? body.itemId : null,
        description: typeof body.description === "string" ? body.description : "",
        signature: body.signature,
      });
      res.status(201).json({ merchant });
    } catch (error) {
      if (error instanceof MerchantError) {
        sendError(res, error.status, error.code, error.message);
        return;
      }
      throw error;
    }
  };
}

function chatHandler(registry: MerchantRegistry, paywall: Paywall) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const body = req.body as { message?: unknown } | undefined;
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    if (message === "") {
      sendError(res, 400, "invalid_message", "Send a message that names a merchant.");
      return;
    }
    const merchant = registry.findInText(message);
    if (!merchant) {
      const names = registry.list().map((entry) => entry.name).join(", ");
      res.json({
        reply: names
          ? `No merchant matched that request. Available merchants: ${names}.`
          : "No merchants are registered yet.",
        merchant: null,
        purchase: null,
      });
      return;
    }
    if (!merchant.itemId || !paywall.hasItem(merchant.itemId)) {
      res.json({
        reply: [
          `${merchant.name} charges ${merchant.priceUsdc} ${merchant.asset},`,
          "but this demo has no delivery item for that merchant.",
        ].join(" "),
        merchant,
        purchase: null,
      });
      return;
    }
    try {
      const purchase = await paywall.buyWithDemoWallet(merchant.itemId);
      const tx = purchase.receipt.settlement.txHash;
      const mode = purchase.receipt.settlement.mode;
      const payment = `Paid from the demo agent wallet (${mode}${tx ? `, ${tx}` : ""}).`;
      res.json({
        reply: [
          `${merchant.name} charged ${merchant.priceUsdc} ${merchant.asset}.`,
          payment,
          `Delivered "${purchase.receipt.itemLabel}".`,
        ].join(" "),
        merchant,
        purchase,
      });
    } catch (error) {
      if (error instanceof SpendControlError) {
        res.status(402).json({
          code: error.code,
          message: error.message,
          details: error.details,
        });
        return;
      }
      if (error instanceof SettlementFailedError) {
        sendError(res, 502, "settlement_failed", error.message);
        return;
      }
      next(error);
    }
  };
}

export function registerMerchantRoutes(
  app: Express,
  registry: MerchantRegistry,
  paywall: Paywall,
): void {
  app.get("/api/merchants", (_req: Request, res: Response) => {
    res.json({ merchants: registry.list() });
  });
  app.get("/api/merchants/:id", merchantHandler(registry));
  app.post("/api/merchants", registerHandler(registry));
  app.post("/api/chat", chatHandler(registry, paywall));
}

export type { MerchantView };
