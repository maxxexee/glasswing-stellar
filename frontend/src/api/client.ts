import type {
  ChannelSummary,
  ChannelView,
  ChatResponse,
  DemoInfo,
  Health,
  MerchantRecord,
  PaywallInfo,
  PaywallPurchase,
  PaywallReceipt,
  SessionReceipt,
  StreamRow,
  WalletLimits,
} from "./types.js";

const REQUEST_TIMEOUT_MS = 15_000;
const AUTH_KEY = "glasswing.wallet";
const PAYMENT_REQUIRED_HEADER = "PAYMENT-REQUIRED";
const PAYMENT_SIGNATURE_HEADER = "PAYMENT-SIGNATURE";
const PAYMENT_RESPONSE_HEADER = "PAYMENT-RESPONSE";

type X402Quote = {
  accepts?: Array<{ extra?: { paymentId?: unknown } }>;
};

type X402ItemResponse = {
  success?: unknown;
  receipt?: PaywallReceipt;
  errorReason?: unknown;
};

function authToken(): string | null {
  try {
    const stored = JSON.parse(localStorage.getItem(AUTH_KEY) ?? "null") as { token?: unknown } | null;
    return typeof stored?.token === "string" && stored.token !== "" ? stored.token : null;
  } catch {
    return null;
  }
}

function authHeaders(): Record<string, string> {
  const token = authToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function decodeHeader<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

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

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${apiBase()}${path}`, { ...init, signal: controller.signal });
  } catch (error: unknown) {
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

async function request<T>(
  path: string,
  method: "GET" | "POST" = "GET",
  body?: unknown,
): Promise<T> {
  const headers = authHeaders();
  const init: RequestInit = { method };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  if (Object.keys(headers).length > 0) init.headers = headers;
  const response = await send(path, init);
  const parsed: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const { code, message } = readError(parsed, response.status);
    throw new ApiError(response.status, code, message);
  }
  return parsed as T;
}

async function buyItem(itemId: string): Promise<{ purchase: PaywallPurchase }> {
  const path = `/api/x402/item?itemId=${encodeURIComponent(itemId)}`;
  const baseHeaders = authHeaders();
  const quoteResponse = await send(path, { headers: baseHeaders });
  if (quoteResponse.status !== 402) {
    const body: unknown = await quoteResponse.json().catch(() => null);
    const { code, message } = readError(body, quoteResponse.status);
    throw new ApiError(quoteResponse.status, code, message);
  }
  const required = decodeHeader<X402Quote>(quoteResponse.headers.get(PAYMENT_REQUIRED_HEADER));
  const paymentId = required?.accepts?.[0]?.extra?.paymentId;
  if (typeof paymentId !== "string" || paymentId === "") {
    throw new ApiError(502, "invalid_x402_quote", "The 402 quote has no paymentId.");
  }
  const proof = await request<{ paymentSignature: string }>("/api/demo/item-proof", "POST", {
    itemId,
    paymentId,
  });
  const paidResponse = await send(path, {
    headers: { ...baseHeaders, [PAYMENT_SIGNATURE_HEADER]: proof.paymentSignature },
  });
  if (!paidResponse.ok) {
    const body: unknown = await paidResponse.json().catch(() => null);
    const { code, message } = readError(body, paidResponse.status);
    throw new ApiError(paidResponse.status, code, message);
  }
  const settlement = decodeHeader<X402ItemResponse>(
    paidResponse.headers.get(PAYMENT_RESPONSE_HEADER),
  );
  const receipt = settlement?.receipt;
  if (settlement?.success !== true || !receipt) {
    throw new ApiError(502, "invalid_x402_response", "The gateway returned no item receipt.");
  }
  const content = await paidResponse.text();
  const item = {
    id: receipt.itemId,
    label: receipt.itemLabel,
    detail: "",
    mimeType: receipt.mimeType,
    priceUsdc: receipt.priceUsdc,
  };
  return { purchase: { item, receipt, content } };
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
  buyItem,
  merchants: () => request<{ merchants: MerchantRecord[] }>("/api/merchants"),
  chat: (message: string) =>
    request<ChatResponse>("/api/chat", "POST", { message }),
  walletLimits: () => request<WalletLimits>("/api/x402/wallet"),
  settleSession: async (id: string) => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        return await request<{ receipt: SessionReceipt }>(
          `/api/sessions/${encodeURIComponent(id)}/settle?attempt=${attempt}`,
          "POST",
        );
      } catch (error: unknown) {
        lastError = error;
        if (!(error instanceof ApiError) || error.code !== "session_not_found") throw error;
        await new Promise((resolve) => window.setTimeout(resolve, 150));
      }
    }
    throw lastError;
  },
};
