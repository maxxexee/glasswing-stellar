import express, { type Express, type Request, type Response } from "express";

import type { Config } from "./config.js";
import { emptyVaultQuery, type VaultQuery } from "./store.js";
import type { Health } from "./types.js";

type AppOptions = {
  config: Config;
  vaults?: VaultQuery;
};

function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ code, message });
}

export function createApp({ config, vaults = emptyVaultQuery }: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.get("/api/health", async (_req: Request, res: Response) => {
    const listed = await vaults.list();
    const health: Health = {
      ok: true,
      network: config.STELLAR_NETWORK,
      token: {
        code: config.TOKEN_CODE,
        contract: config.TOKEN_CONTRACT ?? null,
        decimals: config.TOKEN_DECIMALS,
      },
      pricePerTokenUsdc: config.PRICE_PER_TOKEN_USDC,
      vaultCount: listed.length,
      configured: {
        channel: Boolean(config.CHANNEL_CONTRACT),
        mpp: Boolean(config.MPP_SECRET_KEY),
      },
    };
    res.json(health);
  });

  app.get("/api/vaults", async (_req: Request, res: Response) => {
    res.json({ vaults: await vaults.list() });
  });

  app.get("/api/vaults/:address", async (req: Request, res: Response) => {
    const address = req.params.address;
    if (typeof address !== "string" || address === "") {
      sendError(res, 400, "bad_address", "Vault address is required.");
      return;
    }
    const vault = await vaults.get(address);
    if (!vault) {
      sendError(res, 404, "vault_not_found", "No vault with that address.");
      return;
    }
    res.json(vault);
  });

  app.get("/api/vaults/:address/streams", async (req: Request, res: Response) => {
    const address = req.params.address;
    if (typeof address !== "string" || address === "") {
      sendError(res, 400, "bad_address", "Vault address is required.");
      return;
    }
    const raw = Number.parseInt(String(req.query.limit ?? "25"), 10);
    const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), 100) : 25;
    res.json({ streams: await vaults.streams(address, limit) });
  });

  app.use((_req: Request, res: Response) => {
    sendError(res, 404, "not_found", "Unknown route.");
  });

  return app;
}
