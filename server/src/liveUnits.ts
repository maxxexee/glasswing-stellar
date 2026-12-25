/** Live model unit sources for per-token and per-second billing. */

import { arrayUnitSource, type UnitSource } from "./meteredSession.js";
import { openModelStream, type ModelConfig, type ModelRun } from "./modelSource.js";
import { chunkTokens, promptForPreset, tokensForPreset } from "./scriptedSource.js";
import { CUSTOM_PRESET_ID, StreamRequestError } from "./streamRequest.js";
import type { BillingMode } from "./types.js";

type TokenPump = {
  takeAvailable(): string[];
  isEnded(): boolean;
  error(): unknown;
  waitForTokens(timeoutMs: number): Promise<boolean>;
  close(): void;
};

type PumpState = {
  buffered: string[];
  ended: boolean;
  failure: unknown;
};

/** Drains the model iterator into a buffer and calls notify on every change. */
function fillBuffer(run: ModelRun, state: PumpState, notify: () => void): void {
  const iterator = run.tokens[Symbol.asyncIterator]();
  void (async () => {
    try {
      while (true) {
        const result = await iterator.next();
        if (result.done) break;
        state.buffered.push(result.value);
        notify();
      }
    } catch (error) {
      state.failure = error;
    } finally {
      state.ended = true;
      notify();
    }
  })();
}

/** Buffers model tokens so metering can wait for the next token or the end of the stream. */
function pumpTokens(run: ModelRun): TokenPump {
  const state: PumpState = { buffered: [], ended: false, failure: null };
  let wake: (() => void) | null = null;
  const notify = (): void => {
    const current = wake;
    wake = null;
    current?.();
  };
  fillBuffer(run, state, notify);
  return {
    takeAvailable() {
      return state.buffered.splice(0, state.buffered.length);
    },
    isEnded: () => state.ended,
    error: () => state.failure,
    waitForTokens(timeoutMs: number) {
      if (state.buffered.length > 0 || state.ended) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          if (wake === onActivity) wake = null;
          resolve(false);
        }, Math.max(0, timeoutMs));
        const onActivity = (): void => {
          clearTimeout(timer);
          resolve(true);
        };
        wake = onActivity;
      });
    },
    close() {
      state.ended = true;
      run.close();
      notify();
    },
  };
}

/** Token mode yields one real model token per unit. */
function liveTokenSource(run: ModelRun): UnitSource {
  const iterator = run.tokens[Symbol.asyncIterator]();
  return {
    total: null,
    async next() {
      const result = await iterator.next();
      return result.done ? null : result.value;
    },
    close() {
      run.close();
    },
  };
}

/**
 * Second mode yields one unit per started wall-clock second that delivers model
 * output. Text that arrives in the same second ships in one unit. An idle
 * second with no output is not billed.
 */
function meteredSecondSource(pump: TokenPump, intervalMs: number): UnitSource {
  const windowMs = Math.max(1, intervalMs);
  let windowStart = Date.now();
  return {
    total: null,
    async next(): Promise<string | null> {
      while (true) {
        const parts: string[] = [];
        const deadline = windowStart + windowMs;
        while (true) {
          const remaining = deadline - Date.now();
          if (remaining <= 0) break;
          const activity = await pump.waitForTokens(remaining);
          parts.push(...pump.takeAvailable());
          if (pump.isEnded() || !activity) break;
        }
        if (parts.length > 0) {
          windowStart = Date.now();
          return parts.join("");
        }
        const failure = pump.error();
        if (failure !== null) throw failure;
        if (pump.isEnded()) return null;
        windowStart = Date.now();
      }
    },
    close() {
      pump.close();
    },
  };
}

/**
 * Opens a live model source. Token mode yields one real token per unit. Second
 * mode bills real elapsed seconds while the model writes output.
 */
export async function openLiveSource(
  model: ModelConfig,
  prompt: string,
  billingMode: BillingMode,
  secondIntervalMs: number,
): Promise<UnitSource> {
  const run = await openModelStream(model, prompt);
  if (billingMode === "token") return liveTokenSource(run);
  return meteredSecondSource(pumpTokens(run), secondIntervalMs);
}

export type StreamSourceOptions = {
  model: ModelConfig | null;
  presetId: string;
  prompt: string | null;
  billingMode: BillingMode;
  tokensPerSecond: number;
  tokenIntervalMs: number;
  secondIntervalMs: number;
};

export type StreamSource = { source: UnitSource; intervalMs: number };

/** Opens a live model source when configured, else scripted preset units. */
export async function openStreamSource(options: StreamSourceOptions): Promise<StreamSource> {
  const { model, presetId, prompt, billingMode } = options;
  const secondInterval = billingMode === "second" ? options.secondIntervalMs : options.tokenIntervalMs;
  if (model) {
    const promptText = prompt ?? promptForPreset(presetId);
    if (!promptText) throw new StreamRequestError("invalid_preset", "Pick a preset from GET /api/demo.");
    const source = await openLiveSource(model, promptText, billingMode, options.secondIntervalMs);
    return { source, intervalMs: 0 };
  }
  if (presetId === CUSTOM_PRESET_ID) {
    throw new StreamRequestError("model_unavailable", "Live prompts need a configured model adapter.");
  }
  const tokens = tokensForPreset(presetId) ?? [];
  const units = billingMode === "second" ? chunkTokens(tokens, options.tokensPerSecond) : tokens;
  return { source: arrayUnitSource(units), intervalMs: secondInterval };
}
