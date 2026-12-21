import type {
  ChannelSummary,
  ChannelView,
  DemoInfo,
  Health,
  PaywallInfo,
  PaywallPurchase,
  SessionReceipt,
  StreamRow,
  WalletLimits,
} from "./types.js";

const REQUEST_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiBase(): string {
  return import.meta.env.VITE_API_BASE ?? "";
}

export function readError(body: unknown, status: number): { code: string; message: string } {
  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    const code = typeof record.code === "string" ? record.code : `http_${status}`;
    const message =
      typeof record.message === "string" ? record.message : `The API returned ${status}.`;
    return { code, message };
  }
  return { code: `http_${status}`, message: `The API returned ${status}.` };
}

async function request<T>(
  path: string,
  method: "GET" | "POST" = "GET",
  body?: unknown,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const init: RequestInit = { method, signal: controller.signal };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  try {
    const response = await fetch(`${apiBase()}${path}`, init);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const { code, message } = readError(body, response.status);
      throw new ApiError(response.status, code, message);
    }
    return body as T;
  } catch (error: unknown) {
    if (error instanceof ApiError) throw error;
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    throw new ApiError(
      0,
      timedOut ? "api_timeout" : "api_unreachable",
      timedOut
        ? "The gateway did not answer in time. Try again."
        : "Cannot reach the gateway. Check that it is running on port 4000.",
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export const api = {
  health: () => request<Health>("/api/health"),
  channels: () => request<{ channels: ChannelSummary[] }>("/api/channels"),
  channel: (address: string) =>
    request<ChannelView>(`/api/channels/${encodeURIComponent(address)}`),
  streams: (address: string, limit = 25) =>
    request<{ streams: StreamRow[] }>(
      `/api/channels/${encodeURIComponent(address)}/streams?limit=${limit}`,
    ),
  demo: () => request<DemoInfo>("/api/demo"),
  paywall: () => request<PaywallInfo>("/api/x402/items"),
  buyItem: (itemId: string) =>
    request<{ purchase: PaywallPurchase }>("/api/demo/item", "POST", { itemId }),
  walletLimits: () => request<WalletLimits>("/api/x402/wallet"),
  settleSession: (id: string) =>
    request<{ receipt: SessionReceipt }>(
      `/api/sessions/${encodeURIComponent(id)}/settle`,
      "POST",
    ),
};
