import type { Health, StreamRow, VaultSummary, VaultView } from "./types.js";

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

function baseUrl(): string {
  return import.meta.env.VITE_API_BASE ?? "";
}

function readError(body: unknown, status: number): { code: string; message: string } {
  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    const code = typeof record.code === "string" ? record.code : `http_${status}`;
    const message =
      typeof record.message === "string" ? record.message : `The API returned ${status}.`;
    return { code, message };
  }
  return { code: `http_${status}`, message: `The API returned ${status}.` };
}

async function get<T>(path: string): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl()}${path}`, { signal: controller.signal });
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
  health: () => get<Health>("/api/health"),
  vaults: () => get<{ vaults: VaultSummary[] }>("/api/vaults"),
  vault: (address: string) => get<VaultView>(`/api/vaults/${encodeURIComponent(address)}`),
  streams: (address: string, limit = 25) =>
    get<{ streams: StreamRow[] }>(
      `/api/vaults/${encodeURIComponent(address)}/streams?limit=${limit}`,
    ),
};
