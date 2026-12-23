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

/** Async text source. `total` is null when the output length is not known at open. */
export type UnitSource = {
  readonly total: number | null;
  next(): Promise<string | null>;
  close(): void;
};

export type SessionSnapshot = {
  id: string;
  channelAddress: string;
  network: Network;
  presetId: string;
  billingMode: BillingMode;
  phase: SessionPhase;
  outcome: SessionOutcome | null;
  unitsDelivered: number;
  totalUnits: number | null;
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
  totalUnits: number | null;
  commitment: CommitmentRecord;
  committedUnits: bigint;
  leftUnits: bigint;
};

/** Produces a verified signature for the given cumulative amount. Throws on signing failure. */
export type CommitmentSigner = (amountUnits: bigint) => CommitmentRecord;

type SessionBaseOptions = {
  id: string;
  channelAddress: string;
  network: Network;
  presetId: string;
  billingMode: BillingMode;
  pricePerUnitUnits: bigint;
  budgetUnits: bigint;
  /** Channel-wide amount already signed before this session's first unit. */
  baseUnits?: bigint;
  signer: CommitmentSigner;
  now?: () => Date;
};

export type SessionOptions = SessionBaseOptions & {
  /** Fixed output units. Omit when supplying a live `source`. */
  units?: readonly string[];
  /** Live output source. Takes precedence over `units` when both are set. */
  source?: UnitSource;
};

/** Wraps a fixed unit list as an async source. */
export function arrayUnitSource(units: readonly string[]): UnitSource {
  let index = 0;
  return {
    total: units.length,
    async next() {
      const unit = units[index];
      index += 1;
      return unit ?? null;
    },
    close() {},
  };
}

function cloneSnapshot(snapshot: SessionSnapshot): SessionSnapshot {
  return {
    ...snapshot,
    latestCommitment: { ...snapshot.latestCommitment },
    settlement: snapshot.settlement ? { ...snapshot.settlement } : null,
  };
}

export class MeteredSession {
  private current: SessionSnapshot;
  private readonly source: UnitSource;
  private readonly signer: CommitmentSigner;
  private readonly baseUnits: bigint;
  private readonly now: () => Date;
  private sourceClosed = false;

  constructor(options: SessionOptions) {
    if (options.pricePerUnitUnits <= 0n) throw new RangeError("price per unit must be positive");
    if (options.budgetUnits < 0n) throw new RangeError("session budget must not be negative");
    const baseUnits = options.baseUnits ?? 0n;
    if (baseUnits < 0n) throw new RangeError("channel base amount must not be negative");
    const source = options.source ?? arrayUnitSource(options.units ?? []);
    if (source.total !== null && source.total === 0) {
      throw new RangeError("stream output needs at least one unit");
    }
    this.source = source;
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
      totalUnits: source.total,
      committedUnits: 0n,
      budgetUnits: options.budgetUnits,
      pricePerUnitUnits: options.pricePerUnitUnits,
      latestCommitment: initial,
      settlement: null,
      startedAt: this.now().toISOString(),
      endedAt: null,
    };
  }

  /** Highest number of units the budget can pay for, capped by known output length. */
  get maxUnits(): number {
    const byBudget = this.current.budgetUnits / this.current.pricePerUnitUnits;
    if (this.current.totalUnits === null) return Number(byBudget);
    if (byBudget >= BigInt(this.current.totalUnits)) return this.current.totalUnits;
    return Number(byBudget);
  }

  snapshot(): SessionSnapshot {
    return cloneSnapshot(this.current);
  }

  /**
   * Pulls the next unit, signs its cumulative commitment, and returns it.
   * Returns null when the stream ended, was walked away, or hit the budget.
   */
  async nextUnit(): Promise<UnitGrant | null> {
    if (this.current.phase !== "streaming") return null;
    if (
      this.current.totalUnits !== null &&
      this.current.unitsDelivered >= this.current.totalUnits
    ) {
      this.stop("completed");
      return null;
    }
    let text: string | null;
    try {
      text = await this.source.next();
    } catch (error) {
      if (this.current.phase !== "streaming") return null;
      this.closeSource();
      throw error;
    }
    if (this.current.phase !== "streaming") return null;
    if (text === null) {
      this.stop("completed");
      return null;
    }
    const index = this.current.unitsDelivered + 1;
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

  private closeSource(): void {
    if (this.sourceClosed) return;
    this.sourceClosed = true;
    this.source.close();
  }

  private stop(outcome: SessionOutcome): void {
    this.closeSource();
    const phase: SessionPhase = outcome === "completed" ? "ended" : outcome;
    this.current = { ...this.current, phase, outcome, endedAt: this.now().toISOString() };
  }
}
