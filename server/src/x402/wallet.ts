/** Agent wallet with a saved rolling budget and pending reservations. No starter allowance exists. */

import {
  SpendControlError,
  type LedgerEntry,
  type PaymentRequirement,
  type ResolvedSpendControls,
  type WalletSummary,
} from "./types.js";
import { assertRequirementAllowed, parseDuration } from "./policy.js";
import { SpendTracker, type SpendTrackerOptions } from "./spendTracker.js";

const RESERVATION_TTL_MS = 10 * 60_000;

export type AgentWalletOptions = {
  id: string;
  name: string;
  address: string;
  controls: ResolvedSpendControls;
  trackerOptions?: SpendTrackerOptions;
  now?: () => number;
  onApproachingLimit?: (spent: bigint, limit: bigint, asset: string, threshold: number) => void;
};

export type AuthorizeResult = {
  reservationId: string;
  atomicAmount: bigint;
};

export type CaptureResult = {
  spentInWindow: bigint;
  released: bigint;
};

/** In-memory registry of wallets that have an owner-saved policy. Unknown wallets are refused. */
export class AgentWalletRegistry {
  private readonly wallets = new Map<string, AgentWallet>();

  register(wallet: AgentWallet): void {
    this.wallets.set(wallet.address, wallet);
  }

  get(address: string): AgentWallet | null {
    return this.wallets.get(address) ?? null;
  }

  require(address: string): AgentWallet {
    const wallet = this.wallets.get(address);
    if (!wallet) {
      throw new SpendControlError(
        "wallet_not_configured",
        `Wallet ${address} has no saved spending limit. An owner must configure one first.`,
        { payer: address },
      );
    }
    return wallet;
  }

  list(): AgentWallet[] {
    return [...this.wallets.values()];
  }
}

function requireSavedLimit(controls: ResolvedSpendControls): {
  limit: bigint;
  asset: string;
  windowMs: number;
} {
  const cumulative = controls.maxCumulativeSpend;
  if (!cumulative) {
    throw new SpendControlError(
      "configuration_invalid",
      "An agent wallet requires an explicit maxCumulativeSpend. There is no starter allowance.",
    );
  }
  const windowMs = controls.windowMs ?? parseDuration("24h");
  if (windowMs <= 0) {
    throw new SpendControlError(
      "configuration_invalid",
      "An agent wallet requires a positive rolling spend window.",
    );
  }
  return { limit: cumulative.atomic, asset: cumulative.asset, windowMs };
}

export class AgentWallet {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  private readonly controls: ResolvedSpendControls;
  private readonly tracker: SpendTracker;
  private readonly limitAtomic: bigint;
  private readonly limitAsset: string;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly onApproachingLimit?: AgentWalletOptions["onApproachingLimit"];
  private readonly notified = new Map<string, Set<number>>();

  constructor(options: AgentWalletOptions) {
    this.id = options.id;
    this.name = options.name;
    this.address = options.address;
    this.controls = options.controls;
    const saved = requireSavedLimit(options.controls);
    this.limitAtomic = saved.limit;
    this.limitAsset = saved.asset;
    this.windowMs = saved.windowMs;
    this.now = options.now ?? (() => Date.now());
    this.onApproachingLimit = options.onApproachingLimit;
    this.tracker = new SpendTracker({
      ...options.trackerOptions,
      now: options.trackerOptions?.now ?? this.now,
      maxLedgerEntries: options.trackerOptions?.maxLedgerEntries ?? options.controls.maxLedgerEntries,
    });
  }

  /** Checks a requirement and reserves its full amount against the rolling budget. */
  authorizeSession(requirement: PaymentRequirement): AuthorizeResult {
    const atomic = assertRequirementAllowed(this.controls, requirement);
    this.requireBudgetAsset(requirement);
    const since = this.now() - this.windowMs;
    const spent = this.tracker.spent(this.limitAsset, since);
    const pending = this.tracker.pending(this.limitAsset);
    const attempted = spent + pending + atomic;
    if (attempted > this.limitAtomic) {
      throw new SpendControlError(
        "cumulative_cap",
        `Payment ${atomic} would bring spend to ${attempted}, above the rolling limit ${this.limitAtomic}.`,
        {
          attempted: attempted.toString(),
          limit: this.limitAtomic.toString(),
          asset: this.limitAsset,
          network: requirement.network,
          payTo: requirement.payTo,
        },
      );
    }
    const reservation = this.tracker.reserve({
      atomicAmount: atomic,
      asset: requirement.asset,
      network: requirement.network,
      payTo: requirement.payTo,
      expiresAt: this.now() + RESERVATION_TTL_MS,
    });
    return { reservationId: reservation.id, atomicAmount: atomic };
  }

  private requireBudgetAsset(requirement: PaymentRequirement): void {
    if (requirement.asset !== this.limitAsset) {
      throw new SpendControlError(
        "asset_not_allowed",
        `Wallet ${this.address} only has a budget for asset ${this.limitAsset}.`,
        { asset: requirement.asset, network: requirement.network, payTo: requirement.payTo },
      );
    }
  }

  /** Confirms delivered spend. Voucher-only steps inside a session do not create another outflow. */
  capture(reservationId: string, actualAtomic: bigint): CaptureResult {
    const reservation = this.tracker.reservation(reservationId);
    if (!reservation) {
      throw new SpendControlError("reservation_not_found", `No reservation with id ${reservationId}.`);
    }
    const now = this.now();
    const before = this.tracker.spent(this.limitAsset, now - this.windowMs);
    this.tracker.capture(reservationId, actualAtomic);
    const after = this.tracker.spent(this.limitAsset, now - this.windowMs);
    this.notifyCrossings(before, after);
    return { spentInWindow: after, released: reservation.atomicAmount - actualAtomic };
  }

  release(reservationId: string): boolean {
    return this.tracker.release(reservationId);
  }

  summary(): WalletSummary {
    const spentInWindow = this.tracker.spent(this.limitAsset, this.now() - this.windowMs);
    const pending = this.tracker.pending(this.limitAsset);
    const remaining = this.limitAtomic - spentInWindow - pending;
    const entries: LedgerEntry[] = this.tracker
      .allEntries()
      .filter((entry) => entry.asset === this.limitAsset)
      .slice(-50);
    return {
      wallet: { id: this.id, name: this.name, address: this.address },
      limit: { atomic: this.limitAtomic, asset: this.limitAsset },
      windowMs: this.windowMs,
      maxAmountPerPayment: this.controls.maxAmountPerPayment,
      allowedNetworks: [...this.controls.allowedNetworks],
      allowedAssets: [...this.controls.allowedAssets],
      allowedPayees: [...this.controls.allowedPayees],
      thresholds: [...this.controls.approachingLimitThresholds],
      spentInWindow,
      pending,
      remaining: remaining > 0n ? remaining : 0n,
      ledger: entries,
    };
  }

  private notifyCrossings(before: bigint, after: bigint): void {
    const thresholds = this.controls.approachingLimitThresholds;
    let fired = this.notified.get(this.limitAsset);
    if (!fired) {
      fired = new Set<number>();
      this.notified.set(this.limitAsset, fired);
    }
    for (const threshold of thresholds) {
      const scaled = BigInt(Math.round(threshold * 1_000_000));
      const beforeScaled = before * 1_000_000n;
      const afterScaled = after * 1_000_000n;
      const target = scaled * this.limitAtomic;
      if (beforeScaled >= target && afterScaled < target) fired.delete(threshold);
      if (beforeScaled < target && afterScaled >= target && !fired.has(threshold)) {
        fired.add(threshold);
        this.emitThreshold(after, threshold);
      }
    }
  }

  private emitThreshold(spent: bigint, threshold: number): void {
    try {
      this.onApproachingLimit?.(spent, this.limitAtomic, this.limitAsset, threshold);
    } catch (error) {
      process.stderr.write(`approaching limit callback failed: ${String(error)}\n`);
    }
  }
}
