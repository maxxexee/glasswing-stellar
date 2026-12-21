/** Scripted demo token sources. Swap this module for a real model adapter to stream live inference. */

import type { DemoPreset } from "./types.js";

type PresetText = { id: string; label: string; hint: string; prompt: string; text: string };

const EXPLAIN = [
  "MPP is a payment protocol for HTTP. A client asks for a paid resource and gets a 402",
  "challenge. It signs a payment, retries, and gets the answer. In channel mode the client",
  "opens one Stellar payment channel, then pays by signing cumulative commitments off chain.",
  "The gateway verifies each commitment before it releases the next token. Glasswing adds a",
  "session budget, so an agent can stream per-token payments to one inference provider and",
  "never spend more than the owner set.",
].join(" ");

const PRICING = [
  "Per-request pricing guesses what an answer will cost. A short reply overpays. A long reply",
  "loses money for the provider. Per-token pricing charges for the output that exists. x402",
  "pays per call, and Base Micropayments nets many calls every 60 seconds. Glasswing pays",
  "inside the stream, one commitment per token. The agent can stop mid-answer and pay for",
  "exactly the tokens it received. The provider settles once, and the rest of the session",
  "budget goes back to the owner.",
].join(" ");

const LAUNCH = [
  "Ship the payment rail first. Open a Stellar channel with USDC, one payee, and a session",
  "budget. Wire the gateway to a real model endpoint and meter output tokens. Publish the",
  "contract id and one close transaction. Then add a policy for daily budgets. Next, add a",
  "usage page for the provider. After that, add a client library for agents that handles 402,",
  "commitments, and walk away. Finally, write the limits page before a reviewer asks for it.",
].join(" ");

const LONG_PARAGRAPH = [
  "A streaming inference session pays for output as it arrives. Each token is a small unit of",
  "work. The gateway signs a new cumulative commitment before it releases the next token. The",
  "channel contract accepts any commitment up to the session budget and rejects anything",
  "above it. The provider does not have to trust the agent's meter. The agent does not have",
  "to prepay for tokens that do not exist. When the answer ends, or when the agent walks",
  "away mid-sentence, the provider settles the latest commitment in one transaction. The rest",
  "of the session budget returns to the owner. This paragraph repeats to show what happens",
  "when an answer is longer than the session budget allows.",
].join(" ");

const PRESETS: readonly PresetText[] = [
  {
    id: "explain",
    label: "Explain MPP in one answer",
    hint: "Short answer. Ends on its own, then settles.",
    prompt: "Explain MPP, the Machine Payments Protocol, in one short answer for a developer. Mention channel mode.",
    text: EXPLAIN,
  },
  {
    id: "pricing",
    label: "Why pay per token?",
    hint: "Short answer. Compare per-call pricing with a stream.",
    prompt: "Explain why pay-per-token pricing beats per-request pricing for AI inference. Keep it short.",
    text: PRICING,
  },
  {
    id: "launch",
    label: "Ship it: a five step plan",
    hint: "Short answer. Written for an agent.",
    prompt: "Give a five step plan to ship a streaming payment product for AI inference on Stellar.",
    text: LAUNCH,
  },
  {
    id: "long",
    label: "Long answer: hit the cap",
    hint: "More tokens than the budget allows. The stream must stop at the cap.",
    prompt: "Explain how streaming inference payments work on a payment channel. Write two long paragraphs.",
    text: `${LONG_PARAGRAPH} `.repeat(4),
  },
];

export function tokenize(text: string): string[] {
  const words = text.trim().split(/\s+/);
  return words.map((word, index) => (index === words.length - 1 ? word : `${word} `));
}

function findPreset(id: string): PresetText | null {
  return PRESETS.find((preset) => preset.id === id) ?? null;
}

function secondsFor(tokens: number, wordsPerSecond: number): number {
  return Math.ceil(tokens / wordsPerSecond);
}

/** Preset list for the terminal picker, with real token and per-second counts. */
export function listPresets(wordsPerSecond = 25): DemoPreset[] {
  return PRESETS.map((preset) => {
    const tokens = tokenize(preset.text).length;
    return {
      id: preset.id,
      label: preset.label,
      detail: `${tokens} tokens. ${preset.hint}`,
      hint: preset.hint,
      tokens,
      seconds: secondsFor(tokens, wordsPerSecond),
    };
  });
}

/** Tokenized scripted output for a preset id, or null when the id is unknown. */
export function tokensForPreset(id: string): string[] | null {
  const preset = findPreset(id);
  return preset ? tokenize(preset.text) : null;
}

/** Groups tokens into one text chunk per billed second. */
export function chunkTokens(tokens: readonly string[], wordsPerSecond: number): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < tokens.length; index += wordsPerSecond) {
    chunks.push(tokens.slice(index, index + wordsPerSecond).join(""));
  }
  return chunks;
}

/** Groups scripted tokens into one text chunk per billed second. */
export function chunksForPreset(id: string, wordsPerSecond: number): string[] | null {
  const tokens = tokensForPreset(id);
  return tokens ? chunkTokens(tokens, wordsPerSecond) : null;
}

/** Prompt sent to a real model adapter for a preset id, or null for an unknown id. */
export function promptForPreset(id: string): string | null {
  return findPreset(id)?.prompt ?? null;
}
