/** Pure session state machine. One signed cumulative commitment per delivered unit. */

import type { BillingMode, Network, SessionOutcome, SessionPhase } from "./types.js";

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
  billingMode: BillingMode;
  phase: SessionPhase;
  outcome: SessionOutcome | null;
  unitsDelivered: number;
  totalUnits: number;
  committedUnits: bigint;
  budgetUnits: bigint;
  pricePerUnitUnits: bigint;
  latestCommitment: CommitmentRecord;
  settlement: SessionSettlement | null;
  startedAt: string;
  endedAt: string | null;
};

export type UnitGrant = {
  index: number;
  text: string;
  totalUnits: number;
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
  billingMode: BillingMode;
  /** Token mode: one word per unit. Second mode: one second of text per unit. */
  units: readonly string[];
  pricePerUnitUnits: bigint;
  budgetUnits: bigint;
  /** Channel-wide amount already signed before this session's first unit. */
  baseUnits?: bigint;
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
  private readonly units: readonly string[];
  private readonly signer: CommitmentSigner;
  private readonly baseUnits: bigint;
  private readonly now: () => Date;

  constructor(options: SessionOptions) {
    if (options.pricePerUnitUnits <= 0n) throw new RangeError("price per unit must be positive");
    if (options.budgetUnits < 0n) throw new RangeError("session budget must not be negative");
    const baseUnits = options.baseUnits ?? 0n;
    if (baseUnits < 0n) throw new RangeError("channel base amount must not be negative");
    if (options.units.length === 0) throw new RangeError("scripted output needs at least one unit");
    this.units = options.units;
    this.signer = options.signer;
    this.baseUnits = baseUnits;
    this.now = options.now ?? (() => new Date());
    const initial = this.signCommitment(baseUnits);
    this.current = {
      id: options.id,
      channelAddress: options.channelAddress,
      network: options.network,
      presetId: options.presetId,
      billingMode: options.billingMode,
      phase: "streaming",
      outcome: null,
      unitsDelivered: 0,
      totalUnits: this.units.length,
      committedUnits: 0n,
      budgetUnits: options.budgetUnits,
      pricePerUnitUnits: options.pricePerUnitUnits,
      latestCommitment: initial,
      settlement: null,
      startedAt: this.now().toISOString(),
      endedAt: null,
    };
  }

  /** Highest number of units the budget can pay for, capped by the scripted content. */
  get maxUnits(): number {
    const byBudget = this.current.budgetUnits / this.current.pricePerUnitUnits;
    if (byBudget >= BigInt(this.current.totalUnits)) return this.current.totalUnits;
    return Number(byBudget);
  }

  snapshot(): SessionSnapshot {
    return cloneSnapshot(this.current);
  }

  /**
   * Signs the next cumulative commitment and releases one unit.
   * Returns null when the stream ended, was walked away, or hit the budget.
   */
  nextUnit(): UnitGrant | null {
    if (this.current.phase !== "streaming") return null;
    const index = this.current.unitsDelivered + 1;
    const text = this.units[index - 1];
    if (text === undefined) {
      this.stop("completed");
      return null;
    }
    const cumulative = BigInt(index) * this.current.pricePerUnitUnits;
    if (cumulative > this.current.budgetUnits) {
      this.stop("budget_exhausted");
      return null;
    }
    const commitment = this.signCommitment(this.baseUnits + cumulative);
    this.current = {
      ...this.current,
      unitsDelivered: index,
      committedUnits: cumulative,
      latestCommitment: commitment,
    };
    return {
      index,
      text,
      totalUnits: this.current.totalUnits,
      commitment,
      committedUnits: cumulative,
      leftUnits: this.current.budgetUnits - cumulative,
    };
  }

  /** Marks a live stream as stopped by the client. Delivered units stay payable. */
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
