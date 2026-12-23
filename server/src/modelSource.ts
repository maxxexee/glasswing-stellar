/** OpenAI-compatible model adapter with native token streaming over SSE. */

import type { Config } from "./config.js";
import { tokenize } from "./scriptedSource.js";

export class ModelFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelFailedError";
  }
}

export type ModelConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
};

type ModelEnv = Pick<Config, "MODEL_BASE_URL" | "MODEL_API_KEY" | "MODEL_NAME" | "MODEL_TIMEOUT_MS">;

export type ModelRun = {
  words: AsyncIterable<string>;
  close(): void;
};

type CompletionBody = {
  choices?: Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }>;
};

/** Returns a model adapter config when both base URL and key are set, else null. */
export function modelConfigFromConfig(config: ModelEnv): ModelConfig | null {
  if (!config.MODEL_BASE_URL || !config.MODEL_API_KEY) return null;
  return {
    baseUrl: config.MODEL_BASE_URL.replace(/\/+$/, ""),
    apiKey: config.MODEL_API_KEY,
    model: config.MODEL_NAME,
    timeoutMs: config.MODEL_TIMEOUT_MS,
  };
}

/** Splits complete words from a text buffer, keeping one trailing space per word. */
function drainWords(buffer: string, flush: boolean): { words: string[]; rest: string } {
  let rest = buffer.replace(/^\s+/, "");
  const words: string[] = [];
  while (true) {
    const match = /^(\S+)\s+/.exec(rest);
    if (!match) break;
    words.push(`${match[1]} `);
    rest = rest.slice(match[0].length);
  }
  if (flush) {
    const tail = rest.trim();
    if (tail !== "") words.push(tail);
    rest = "";
  }
  return { words, rest };
}

function dataPayload(frame: string): string | null {
  const lines = frame
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart());
  if (lines.length === 0) return null;
  return lines.join("\n");
}

function deltaText(payload: string): string | null {
  try {
    const parsed = JSON.parse(payload) as CompletionBody;
    const choice = parsed.choices?.[0];
    const content = choice?.delta?.content ?? choice?.message?.content;
    return typeof content === "string" ? content : null;
  } catch {
    return null;
  }
}

function failureReason(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

function parseCompletion(text: string): string {
  let body: CompletionBody;
  try {
    body = JSON.parse(text) as CompletionBody;
  } catch {
    throw new ModelFailedError("Model endpoint returned invalid JSON.");
  }
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string" || content.trim() === "") {
    throw new ModelFailedError("Model endpoint returned no text.");
  }
  return content;
}

type RunControl = {
  signal: AbortSignal;
  armTimeout(): void;
  clearTimer(): void;
  close(): void;
  closed(): boolean;
  timedOut(): boolean;
};

function createRunControl(timeoutMs: number): RunControl {
  const controller = new AbortController();
  let closed = false;
  let timedOut = false;
  let timer: NodeJS.Timeout | null = null;
  const clearTimer = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    signal: controller.signal,
    armTimeout() {
      clearTimer();
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    },
    clearTimer,
    close() {
      closed = true;
      clearTimer();
      controller.abort();
    },
    closed: () => closed,
    timedOut: () => timedOut,
  };
}

function modelError(error: unknown, control: RunControl): ModelFailedError {
  if (control.timedOut()) return new ModelFailedError("Model request timed out.");
  return new ModelFailedError(`Model request failed: ${failureReason(error)}`);
}

async function fetchCompletion(
  model: ModelConfig,
  prompt: string,
  control: RunControl,
): Promise<Response> {
  try {
    return await fetch(`${model.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${model.apiKey}`,
      },
      body: JSON.stringify({
        model: model.model,
        messages: [{ role: "user", content: prompt }],
        stream: true,
      }),
      signal: control.signal,
    });
  } catch (error) {
    control.clearTimer();
    throw modelError(error, control);
  }
}

async function readJsonContent(response: Response, control: RunControl): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    throw modelError(error, control);
  } finally {
    control.clearTimer();
  }
}

async function* sseWords(
  body: ReadableStream<Uint8Array>,
  control: RunControl,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let pending = "";
  let done = false;
  try {
    while (!done) {
      control.armTimeout();
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
      while (!done) {
        const boundary = buffer.indexOf("\n\n");
        if (boundary === -1) break;
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const payload = dataPayload(frame);
        if (payload === "[DONE]") {
          done = true;
          break;
        }
        const delta = payload === null ? null : deltaText(payload);
        if (delta === null) continue;
        const drained = drainWords(pending + delta, false);
        pending = drained.rest;
        yield* drained.words;
      }
    }
    yield* drainWords(pending, true).words;
  } catch (error) {
    if (control.closed()) return;
    throw modelError(error, control);
  } finally {
    control.clearTimer();
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/**
 * Opens one streaming completion. Resolves after response headers arrive, so
 * HTTP failures surface before a session opens. `close` aborts the upstream
 * request and resolves any pending word as done.
 */
export async function openModelStream(model: ModelConfig, prompt: string): Promise<ModelRun> {
  const control = createRunControl(model.timeoutMs);
  control.armTimeout();
  const response = await fetchCompletion(model, prompt, control);
  if (!response.ok) {
    control.clearTimer();
    throw new ModelFailedError(`Model endpoint returned HTTP ${response.status}.`);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.body || contentType.includes("application/json")) {
    const text = await readJsonContent(response, control);
    const words = tokenize(parseCompletion(text));
    return {
      words: (async function* () {
        yield* words;
      })(),
      close: control.close,
    };
  }
  return { words: sseWords(response.body, control), close: control.close };
}
