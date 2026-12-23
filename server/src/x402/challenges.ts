/** Short-lived x402 quotes. Each paymentId is single-use and expires in five minutes. */

import { buildPaymentRequired } from "./protocol.js";
import type { PaymentRequired, PaymentRequirement, PaymentResource } from "./types.js";

const CHALLENGE_TTL_MS = 5 * 60_000;
const MAX_OPEN_CHALLENGES = 1_000;

/** A quote is bound to one stream preset or one paywall item. */
export type ChallengeScope =
  | { kind: "stream"; presetId: string; prompt: string | null }
  | { kind: "item"; itemId: string };

export type ActiveChallenge = {
  paymentRequired: PaymentRequired;
  requirement: PaymentRequirement;
  scope: ChallengeScope;
  expiresAt: number;
};

export class ChallengeBook {
  private readonly open = new Map<string, ActiveChallenge>();
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(options: { now: () => number; newId: () => string }) {
    this.now = options.now;
    this.newId = options.newId;
  }

  /** Adds a single-use paymentId and expiry to the stream or item terms. */
  issue(resource: PaymentResource, base: PaymentRequirement, scope: ChallengeScope): PaymentRequired {
    this.prune();
    const nonce = this.newId();
    const expiresAt = this.now() + CHALLENGE_TTL_MS;
    const requirement: PaymentRequirement = {
      ...base,
      extra: { ...base.extra, paymentId: nonce, expiresAt: String(expiresAt) },
    };
    const paymentRequired = buildPaymentRequired(resource, [requirement], "PAYMENT-SIGNATURE header is required");
    this.open.set(nonce, { paymentRequired, requirement, scope, expiresAt });
    return paymentRequired;
  }

  /** Returns an unexpired challenge, or null when missing or expired. */
  get(nonce: string): ActiveChallenge | null {
    const challenge = this.open.get(nonce);
    if (!challenge) return null;
    if (challenge.expiresAt <= this.now()) {
      this.open.delete(nonce);
      return null;
    }
    return challenge;
  }

  consume(nonce: string): void {
    this.open.delete(nonce);
  }

  private prune(): void {
    const now = this.now();
    for (const [nonce, challenge] of this.open) {
      if (challenge.expiresAt <= now) this.open.delete(nonce);
    }
    while (this.open.size >= MAX_OPEN_CHALLENGES) {
      const oldest = this.open.keys().next().value;
      if (oldest === undefined) break;
      this.open.delete(oldest);
    }
  }
}
