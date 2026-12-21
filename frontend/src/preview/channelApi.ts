/** Preview channel routes and channel identity for the standalone dashboard. */

import type {
  BillingMode,
  ChannelSummary,
  ChannelView,
  StreamRow,
} from "../api/types.js";
import { jsonResponse } from "./http.js";
import { ITEM_PRICE_USDC } from "./paywallItems.js";
import { formatUnits } from "./units.js";

export const CHANNEL_ADDRESS = "CAUDISZAJOSHSXL5JB7RY25GIHFHKY6Z2NPSX7BPXDHGYGBTCYNUTDDE";
export const OWNER = "GDEPLEBO5YZUR6H2SRGPSQC55LKRJB5YYJZMUKLCMWL664VIVWASPEFQ";
export const PROVIDER = "GDRKAEMMF2JMF6HBECGYSK3CH7MB52PB2GPEUWT6RUNII7C5DDTYE7PP";
export const COMMITMENT_KEY = "GCCS7PMALWMR6KGDQPX7E5D7YGDPHHEJYSJS3FBGMWCWF2B4UTCKYXN6";
export const CHANNEL_LABEL = "Demo inference channel";

export const PRICE_USDC = "0.0001";
export const PRICE_SECOND_USDC = "0.004";
export const BUDGET_USDC = "0.02";
export const BUDGET_UNITS = 200_000n;

const REFUND_WAITING_LEDGERS = 17_280;
const ROW_LIMIT = 240;

export type LatestSessionView = {
  committed: bigint;
  hasReceipt: boolean;
  billingMode: BillingMode;
  delivered: number;
};

export type ChannelApiDeps = {
  createdAt: string;
  rows: StreamRow[];
  latest: () => LatestSessionView | undefined;
};

function channelSummaries(createdAt: string): ChannelSummary[] {
  return [
    {
      address: CHANNEL_ADDRESS,
      label: CHANNEL_LABEL,
      merchant: PROVIDER,
      status: "open",
      createdAt,
    },
  ];
}

function channelView(latest: LatestSessionView | undefined): ChannelView {
  const committed = latest?.committed ?? 0n;
  const withdrawn = latest?.hasReceipt ? committed : 0n;
  return {
    address: CHANNEL_ADDRESS,
    label: CHANNEL_LABEL,
    network: "testnet",
    status: "open",
    explorerUrl: null,
    owner: OWNER,
    merchant: PROVIDER,
    budgetUsdc: BUDGET_USDC,
    committedUsdc: formatUnits(committed),
    withdrawnUsdc: formatUnits(withdrawn),
    leftUsdc: formatUnits(BUDGET_UNITS - committed),
    billingMode: latest?.billingMode ?? "token",
    units: latest?.delivered ?? 0,
    policy: {
      sessionBudgetUsdc: BUDGET_USDC,
      pricePerTokenUsdc: PRICE_USDC,
      pricePerSecondUsdc: PRICE_SECOND_USDC,
      pricePerItemUsdc: ITEM_PRICE_USDC,
      payee: PROVIDER,
      refundWaitingLedgers: REFUND_WAITING_LEDGERS,
      commitmentKey: COMMITMENT_KEY,
    },
  };
}

function handleChannelRoute(
  method: string,
  path: string,
  url: URL,
  deps: ChannelApiDeps,
): Response | null {
  if (method === "GET" && path === "/api/channels") {
    return jsonResponse({ channels: channelSummaries(deps.createdAt) });
  }
  const streamsMatch = /^\/api\/channels\/([^/]+)\/streams$/.exec(path);
  if (method === "GET" && streamsMatch) {
    const address = decodeURIComponent(streamsMatch[1] ?? "");
    const limit = Number(url.searchParams.get("limit") ?? "25");
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, ROW_LIMIT) : 25;
    const streams = address === CHANNEL_ADDRESS ? deps.rows.slice(-safeLimit).reverse() : [];
    return jsonResponse({ streams });
  }
  return null;
}

/** Handles channel list, activity, and detail routes. Returns null for other paths. */
export function handleChannelApi(
  method: string,
  path: string,
  url: URL,
  deps: ChannelApiDeps,
): Response | null {
  const route = handleChannelRoute(method, path, url, deps);
  if (route) return route;
  const channelMatch = /^\/api\/channels\/([^/]+)$/.exec(path);
  if (method !== "GET" || !channelMatch) return null;
  const address = decodeURIComponent(channelMatch[1] ?? "");
  if (address !== CHANNEL_ADDRESS) {
    return jsonResponse({ code: "channel_not_found", message: "No channel with that address." }, 404);
  }
  return jsonResponse(channelView(deps.latest()));
}
