import type { Express, Request, Response } from "express";

import type { Config } from "./config.js";
import type { VaultQuery } from "./store.js";
import type { Health } from "./types.js";

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

export function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ code, message });
}

function healthPayload(config: Config, vaultCount: number): Health {
  return {
    ok: true,
    network: config.STELLAR_NETWORK,
    token: {
      code: config.TOKEN_CODE,
      contract: config.TOKEN_CONTRACT ?? null,
      decimals: config.TOKEN_DECIMALS,
    },
    pricePerTokenUsdc: config.PRICE_PER_TOKEN_USDC,
    vaultCount,
    configured: {
      channel: Boolean(config.CHANNEL_CONTRACT),
      mpp: Boolean(config.MPP_SECRET_KEY),
    },
  };
}

function listLimit(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? DEFAULT_LIMIT), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_LIMIT;
  return Math.min(Math.max(parsed, 1), MAX_LIMIT);
}

function addressParam(req: Request, res: Response): string | null {
  const address = req.params.address;
  if (typeof address !== "string" || address === "") {
    sendError(res, 400, "bad_address", "Vault address is required.");
    return null;
  }
  return address;
}

function healthHandler(config: Config, vaults: VaultQuery) {
  return async (_req: Request, res: Response): Promise<void> => {
    res.json(healthPayload(config, (await vaults.list()).length));
  };
}

function vaultsHandler(vaults: VaultQuery) {
  return async (_req: Request, res: Response): Promise<void> => {
    res.json({ vaults: await vaults.list() });
  };
}

function vaultHandler(vaults: VaultQuery) {
  return async (req: Request, res: Response): Promise<void> => {
    const address = addressParam(req, res);
    if (address === null) return;
    const vault = await vaults.get(address);
    if (!vault) {
      sendError(res, 404, "vault_not_found", "No vault with that address.");
      return;
    }
    res.json(vault);
  };
}

function streamsHandler(vaults: VaultQuery) {
  return async (req: Request, res: Response): Promise<void> => {
    const address = addressParam(req, res);
    if (address === null) return;
    res.json({ streams: await vaults.streams(address, listLimit(req.query.limit)) });
  };
}

export function registerRoutes(app: Express, config: Config, vaults: VaultQuery): void {
  app.get("/api/health", healthHandler(config, vaults));
  app.get("/api/vaults", vaultsHandler(vaults));
  app.get("/api/vaults/:address", vaultHandler(vaults));
  app.get("/api/vaults/:address/streams", streamsHandler(vaults));
}
