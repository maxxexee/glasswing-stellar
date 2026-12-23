import { ApiError, apiBase, readError } from "./client.js";
import type { BillingMode, StreamEvent } from "./types.js";

/** Preset id that tells the gateway to run the supplied live prompt. */
export const CUSTOM_PRESET_ID = "custom";

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** Heartbeats keep a stream alive when the proxy does not forward client disconnects. */
const HEARTBEAT_INTERVAL_MS = 300;

async function openResponse(
  presetId: string,
  billingMode: BillingMode,
  signal: AbortSignal,
  prompt?: string,
): Promise<Response | null> {
  let response: Response;
  try {
    const promptQuery = prompt ? `&prompt=${encodeURIComponent(prompt)}` : "";
    const url =
      `${apiBase()}/api/demo/stream?presetId=${encodeURIComponent(presetId)}` +
      `&billingMode=${billingMode}&heartbeat=1${promptQuery}`;
    response = await fetch(url, { signal });
  } catch (error: unknown) {
    if (signal.aborted || isAbortError(error)) return null;
    throw new ApiError(0, "api_unreachable", "Cannot reach the gateway. Check that it is running on port 4000.");
  }
  if (response.ok) return response;
  const body: unknown = await response.json().catch(() => null);
  const { code, message } = readError(body, response.status);
  throw new ApiError(response.status, code, message);
}

function parseSseBlock(block: string): StreamEvent[] {
  const events: StreamEvent[] = [];
  for (const line of block.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      events.push(JSON.parse(line.slice(6)) as StreamEvent);
    } catch {
      throw new ApiError(0, "bad_stream", "The gateway sent an unreadable stream event.");
    }
  }
  return events;
}

function drainFrames(input: string): { events: StreamEvent[]; rest: string } {
  const events: StreamEvent[] = [];
  let rest = input;
  let splitAt = rest.indexOf("\n\n");
  while (splitAt !== -1) {
    events.push(...parseSseBlock(rest.slice(0, splitAt)));
    rest = rest.slice(splitAt + 2);
    splitAt = rest.indexOf("\n\n");
  }
  return { events, rest };
}

async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
): Promise<Uint8Array | null> {
  try {
    const { done, value } = await reader.read();
    if (done || signal.aborted) return null;
    return value ?? null;
  } catch (error: unknown) {
    if (signal.aborted || isAbortError(error)) return null;
    throw new ApiError(0, "stream_broken", "The stream stopped before the receipt.");
  }
}

/** Reads the demo SSE stream as typed events. Aborting ends the generator quietly. */
export async function* openDemoStream(
  presetId: string,
  billingMode: BillingMode,
  signal: AbortSignal,
  prompt?: string,
): AsyncGenerator<StreamEvent> {
  const response = await openResponse(presetId, billingMode, signal, prompt);
  if (!response) return;
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError(0, "stream_missing", "The gateway returned no stream body.");
  const decoder = new TextDecoder();
  let buffer = "";
  let sessionId: string | null = null;
  let heartbeatTimer: number | null = null;
  let completed = false;

  const sendHeartbeat = (): void => {
    if (sessionId === null) return;
    void fetch(`${apiBase()}/api/sessions/${encodeURIComponent(sessionId)}/heartbeat`, {
      method: "POST",
      keepalive: true,
    }).catch(() => {});
  };
  const settleOnExit = (): void => {
    if (sessionId === null || completed) return;
    void fetch(`${apiBase()}/api/sessions/${encodeURIComponent(sessionId)}/settle`, {
      method: "POST",
      keepalive: true,
    }).catch(() => {});
  };
  const stopHeartbeat = (): void => {
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };
  const onPageHide = (): void => settleOnExit();
  window.addEventListener("pagehide", onPageHide);

  try {
    while (true) {
      const chunk = await readChunk(reader, signal);
      if (chunk === null) break;
      buffer += decoder.decode(chunk, { stream: true });
      const drained = drainFrames(buffer);
      buffer = drained.rest;
      for (const event of drained.events) {
        if (event.type === "challenge") {
          sessionId = event.sessionId;
          sendHeartbeat();
          stopHeartbeat();
          heartbeatTimer = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
        }
        if (event.type === "receipt") completed = true;
        yield event;
      }
    }
  } finally {
    stopHeartbeat();
    window.removeEventListener("pagehide", onPageHide);
    if (!completed) settleOnExit();
    reader.releaseLock();
  }
}
