/** Validation and shared errors for preset and custom live prompt stream requests. */

import { promptForPreset } from "./scriptedSource.js";

export const CUSTOM_PRESET_ID = "custom";
export const MAX_PROMPT_CHARS = 500;

export type StreamRequestErrorCode = "invalid_preset" | "invalid_prompt" | "model_unavailable";

export class StreamRequestError extends Error {
  constructor(
    readonly code: StreamRequestErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StreamRequestError";
  }
}

/** HTTP status for a stream request validation error. */
export function streamRequestStatus(code: StreamRequestErrorCode): number {
  return code === "model_unavailable" ? 503 : 400;
}

/** Trims a custom prompt and rejects empty or oversized text. */
export function normalizePrompt(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const prompt = raw.trim();
  if (prompt.length === 0 || prompt.length > MAX_PROMPT_CHARS) return null;
  return prompt;
}

/** Validates a preset or custom prompt request. Returns the normalized prompt or null. */
export function resolveStreamPrompt(
  presetId: string,
  promptRaw: string | undefined,
  modelEnabled: boolean,
): string | null {
  if (presetId === CUSTOM_PRESET_ID) {
    if (!modelEnabled) {
      throw new StreamRequestError("model_unavailable", "Live prompts need a configured model adapter.");
    }
    const prompt = normalizePrompt(promptRaw);
    if (!prompt) {
      throw new StreamRequestError("invalid_prompt", `Prompt must be 1 to ${MAX_PROMPT_CHARS} characters.`);
    }
    return prompt;
  }
  if (!promptForPreset(presetId)) {
    throw new StreamRequestError("invalid_preset", "Pick a preset from GET /api/demo or use presetId=custom.");
  }
  if (typeof promptRaw === "string" && promptRaw.trim() !== "") {
    throw new StreamRequestError("invalid_prompt", "Use presetId=custom for a custom prompt.");
  }
  return null;
}
