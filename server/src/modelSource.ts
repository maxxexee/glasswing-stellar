/** Optional OpenAI-compatible chat completions source for live model output. */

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

type CompletionBody = { choices?: Array<{ message?: { content?: unknown } }> };

/** Requests one non-streaming completion and returns tokenized output text. */
export async function modelTokens(model: ModelConfig, prompt: string): Promise<string[]> {
  const response = await requestCompletion(model, prompt);
  if (!response.ok) {
    throw new ModelFailedError(`Model endpoint returned HTTP ${response.status}.`);
  }
  const content = await readContent(response);
  if (typeof content !== "string" || content.trim() === "") {
    throw new ModelFailedError("Model endpoint returned no text.");
  }
  return tokenize(content);
}

async function requestCompletion(model: ModelConfig, prompt: string): Promise<Response> {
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
        stream: false,
      }),
      signal: AbortSignal.timeout(model.timeoutMs),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    throw new ModelFailedError(`Model request failed: ${reason}`);
  }
}

async function readContent(response: Response): Promise<unknown> {
  let body: CompletionBody;
  try {
    body = (await response.json()) as CompletionBody;
  } catch {
    throw new ModelFailedError("Model endpoint returned invalid JSON.");
  }
  return body.choices?.[0]?.message?.content;
}
