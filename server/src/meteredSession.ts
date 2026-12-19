/** Pure session state machine. One signed cumulative commitment per delivered token. */

import type { Network, SessionOutcome, SessionPhase } from "./types.js";

export type CommitmentRecord = { amountUnits: bigint; signature: string };

export type SettlementInput = {
  txHash: string | null;
  ledger: number | null;
  closeEffectiveAtLedger: number | null;
  note: string;
};

export type SessionSettlement = SettlementInput & { mode: "simulated" | "onchain" };

export type SessionSnapshot = {
  id: string;
  channelAddress: string;
  network: Network;
  presetId: string;
  phase: SessionPhase;
  outcome: SessionOutcome | null;
  tokensDelivered: number;
  totalTokens: number;
  committedUnits: bigint;
  budgetUnits: bigint;
  pricePerTokenUnits: bigint;
  latestCommitment: CommitmentRecord;
  settlement: SessionSettlement | null;
  startedAt: string;
  endedAt: string | null;
};

export type TokenGrant = {
  index: number;
  text: string;
  totalTokens: number;
  commitment: CommitmentRecord;
  committedUnits: bigint;
  leftUnits: bigint;
};

/** Produces a verified signature for the given cumulative amount. Throws on signing failure. */
export type CommitmentSigner = (amountUnits: bigint) => CommitmentRecord;

export type SessionOptions = {
  id: string;
  channelAddress: string;
  network: Network;
  presetId: string;
  tokens: readonly string[];
  pricePerTokenUnits: bigint;
  budgetUnits: bigint;
  signer: CommitmentSigner;
  now?: () => Date;
};

function cloneSnapshot(snapshot: SessionSnapshot): SessionSnapshot {
  return {
    ...snapshot,
    latestCommitment: { ...snapshot.latestCommitment },
    settlement: snapshot.settlement ? { ...snapshot.settlement } : null,
  };
}

export class MeteredSession {
  private current: SessionSnapshot;
  private readonly tokens: readonly string[];
  private readonly signer: CommitmentSigner;
  private readonly now: () => Date;

  constructor(options: SessionOptions) {
    if (options.pricePerTokenUnits <= 0n) throw new RangeError("price per token must be positive");
    if (options.budgetUnits < 0n) throw new RangeError("session budget must not be negative");
    if (options.tokens.length === 0) throw new RangeError("scripted output needs at least one token");
    this.tokens = options.tokens;
    this.signer = options.signer;
    this.now = options.now ?? (() => new Date());
    const initial = this.signCommitment(0n);
    this.current = {
      id: options.id,
      channelAddress: options.channelAddress,
      network: options.network,
      presetId: options.presetId,
      phase: "streaming",
      outcome: null,
      tokensDelivered: 0,
      totalTokens: this.tokens.length,
      committedUnits: 0n,
      budgetUnits: options.budgetUnits,
      pricePerTokenUnits: options.pricePerTokenUnits,
      latestCommitment: initial,
      settlement: null,
      startedAt: this.now().toISOString(),
      endedAt: null,
    };
  }

  /** Highest number of tokens the budget can pay for. */
  get maxTokens(): number {
    const byBudget = this.current.budgetUnits / this.current.pricePerTokenUnits;
    if (byBudget >= BigInt(this.current.totalTokens)) return this.current.totalTokens;
    return Number(byBudget);
  }

  snapshot(): SessionSnapshot {
    return cloneSnapshot(this.current);
  }

  /**
   * Signs the next cumulative commitment and releases one token.
   * Returns null when the stream ended, was walked away, or hit the budget.
   */
  nextToken(): TokenGrant | null {
    if (this.current.phase !== "streaming") return null;
    const index = this.current.tokensDelivered + 1;
    const text = this.tokens[index - 1];
    if (text === undefined) {
      this.stop("completed");
      return null;
    }
    const cumulative = BigInt(index) * this.current.pricePerTokenUnits;
    if (cumulative > this.current.budgetUnits) {
      this.stop("budget_exhausted");
      return null;
    }
    const commitment = this.signCommitment(cumulative);
    this.current = {
      ...this.current,
      tokensDelivered: index,
      committedUnits: cumulative,
      latestCommitment: commitment,
    };
    return {
      index,
      text,
      totalTokens: this.current.totalTokens,
      commitment,
      committedUnits: cumulative,
      leftUnits: this.current.budgetUnits - cumulative,
    };
  }

  /** Marks a live stream as stopped by the client. Delivered tokens stay payable. */
  walkAway(): void {
    if (this.current.phase === "streaming") this.stop("walked_away");
  }

  /** Closes the session with the latest commitment. Idempotent: later calls keep the first receipt. */
  settle(input: SettlementInput): SessionSnapshot {
    if (this.current.phase === "settled") return this.snapshot();
    if (this.current.phase === "streaming") this.stop("walked_away");
    const settlement: SessionSettlement = { ...input, mode: input.txHash ? "onchain" : "simulated" };
    this.current = { ...this.current, phase: "settled", settlement };
    return this.snapshot();
  }

  private signCommitment(amountUnits: bigint): CommitmentRecord {
    const record = this.signer(amountUnits);
    if (record.amountUnits !== amountUnits) {
      throw new RangeError("signer returned a commitment for a different amount");
    }
    return record;
  }

  private stop(outcome: SessionOutcome): void {
    const phase: SessionPhase = outcome === "completed" ? "ended" : outcome;
    this.current = { ...this.current, phase, outcome, endedAt: this.now().toISOString() };
  }
}
