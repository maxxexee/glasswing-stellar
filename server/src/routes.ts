import type { Express, Request, Response } from "express";

import type { Config } from "./config.js";
import { feeModelInfo } from "./feeModel.js";
import type { ChannelQuery } from "./store.js";
import type { Health } from "./types.js";

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

export function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ code, message });
}

function healthPayload(config: Config, channelCount: number): Health {
  return {
    ok: true,
    network: config.STELLAR_NETWORK,
    token: {
      code: config.TOKEN_CODE,
      contract: config.TOKEN_CONTRACT ?? null,
      decimals: config.TOKEN_DECIMALS,
    },
    pricePerTokenUsdc: config.PRICE_PER_TOKEN_USDC,
    channelCount,
    configured: {
      channel: Boolean(config.CHANNEL_CONTRACT),
      mpp: Boolean(config.MPP_SECRET_KEY),
      feeRelay: Boolean(config.FEE_BUMP_SECRET_KEY),
    },
    fee: feeModelInfo(config),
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
    sendError(res, 400, "bad_address", "Channel address is required.");
    return null;
  }
  return address;
}

function healthHandler(config: Config, channels: ChannelQuery) {
  return async (_req: Request, res: Response): Promise<void> => {
    res.json(healthPayload(config, (await channels.list()).length));
  };
}

function channelsHandler(channels: ChannelQuery) {
  return async (_req: Request, res: Response): Promise<void> => {
    res.json({ channels: await channels.list() });
  };
}

function channelHandler(channels: ChannelQuery) {
  return async (req: Request, res: Response): Promise<void> => {
    const address = addressParam(req, res);
    if (address === null) return;
    const channel = await channels.get(address);
    if (!channel) {
      sendError(res, 404, "channel_not_found", "No channel with that address.");
      return;
    }
    res.json(channel);
  };
}

function streamsHandler(channels: ChannelQuery) {
  return async (req: Request, res: Response): Promise<void> => {
    const address = addressParam(req, res);
    if (address === null) return;
    res.json({ streams: await channels.streams(address, listLimit(req.query.limit)) });
  };
}

export function registerRoutes(app: Express, config: Config, channels: ChannelQuery): void {
  app.get("/api/health", healthHandler(config, channels));
  app.get("/api/channels", channelsHandler(channels));
  app.get("/api/channels/:address", channelHandler(channels));
  app.get("/api/channels/:address/streams", streamsHandler(channels));
}
