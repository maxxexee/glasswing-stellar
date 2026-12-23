/** Live model unit sources for per-token and per-second billing. */

import { arrayUnitSource, type UnitSource } from "./meteredSession.js";
import { openModelStream, type ModelConfig, type ModelRun } from "./modelSource.js";
import { chunkTokens, promptForPreset, tokensForPreset } from "./scriptedSource.js";
import { CUSTOM_PRESET_ID, StreamRequestError } from "./streamRequest.js";
import type { BillingMode } from "./types.js";

type WordPump = {
  nextWord(): Promise<string | null>;
  takeBuffered(limit: number): string[];
  close(): void;
};

/** Reads words from a model stream into a buffer so second mode never blocks for more text. */
function pumpWords(run: ModelRun): WordPump {
  const iterator = run.words[Symbol.asyncIterator]();
  const buffered: string[] = [];
  let ended = false;
  let failure: unknown = null;
  let wake: (() => void) | null = null;
  const notify = (): void => {
    const current = wake;
    wake = null;
    current?.();
  };
  void (async () => {
    try {
      while (true) {
        const result = await iterator.next();
        if (result.done) {
          ended = true;
          notify();
          return;
        }
        buffered.push(result.value);
        notify();
      }
    } catch (error) {
      failure = error;
      ended = true;
      notify();
    }
  })();
  return {
    async nextWord() {
      while (buffered.length === 0 && !ended) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
      if (buffered.length > 0) return buffered.shift() ?? null;
      if (failure !== null) throw failure;
      return null;
    },
    takeBuffered(limit: number) {
      return limit <= 0 ? [] : buffered.splice(0, limit);
    },
    close() {
      ended = true;
      run.close();
      notify();
    },
  };
}

/**
 * Opens a live model source. Token mode yields one word per unit. Second mode
 * yields up to wordsPerSecond words per unit, paced by the stream runner.
 */
export async function openLiveSource(
  model: ModelConfig,
  prompt: string,
  billingMode: BillingMode,
  wordsPerSecond: number,
): Promise<UnitSource> {
  const run = await openModelStream(model, prompt);
  if (billingMode === "token") {
    const iterator = run.words[Symbol.asyncIterator]();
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
  const pump = pumpWords(run);
  return {
    total: null,
    async next() {
      const first = await pump.nextWord();
      if (first === null) return null;
      const rest = pump.takeBuffered(wordsPerSecond - 1);
      return [first, ...rest].join("");
    },
    close() {
      pump.close();
    },
  };
}

export type StreamSourceOptions = {
  model: ModelConfig | null;
  presetId: string;
  prompt: string | null;
  billingMode: BillingMode;
  wordsPerSecond: number;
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
    const source = await openLiveSource(model, promptText, billingMode, options.wordsPerSecond);
    return { source, intervalMs: billingMode === "second" ? options.secondIntervalMs : 0 };
  }
  if (presetId === CUSTOM_PRESET_ID) {
    throw new StreamRequestError("model_unavailable", "Live prompts need a configured model adapter.");
  }
  const words = tokensForPreset(presetId) ?? [];
  const units = billingMode === "second" ? chunkTokens(words, options.wordsPerSecond) : words;
  return { source: arrayUnitSource(units), intervalMs: secondInterval };
}
