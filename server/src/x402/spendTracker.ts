/** Spend ledger with pending reservations. A reservation counts against the budget before signing. */

import { randomUUID } from "node:crypto";

import type { SpendStore } from "./spendStore.js";
import { MemorySpendStore } from "./spendStore.js";
import { SpendControlError, type LedgerEntry, type Reservation } from "./types.js";

const DEFAULT_MAX_LEDGER_ENTRIES = 10_000;
const DEFAULT_MAX_RESERVATIONS = 1_000;
const DEFAULT_RESERVATION_TTL_MS = 10 * 60_000;

export type SpendTrackerOptions = {
  store?: SpendStore;
  maxLedgerEntries?: number;
  maxReservations?: number;
  reservationTtlMs?: number;
  now?: () => number;
  newId?: () => string;
};

export type ReserveInput = {
  atomicAmount: bigint;
  asset: string;
  network: string;
  payTo: string;
  expiresAt?: number | null;
};

function copyEntry(entry: LedgerEntry): LedgerEntry {
  return { ...entry };
}

function copyReservation(reservation: Reservation): Reservation {
  return { ...reservation };
}

export class SpendTracker {
  private readonly store: SpendStore;
  private entries: LedgerEntry[];
  private readonly reservations = new Map<string, Reservation>();
  private readonly maxLedgerEntries: number;
  private readonly maxReservations: number;
  private readonly reservationTtlMs: number;
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(options: SpendTrackerOptions = {}) {
    this.store = options.store ?? new MemorySpendStore();
    this.entries = this.store.load();
    this.maxLedgerEntries = options.maxLedgerEntries ?? DEFAULT_MAX_LEDGER_ENTRIES;
    this.maxReservations = options.maxReservations ?? DEFAULT_MAX_RESERVATIONS;
    this.reservationTtlMs = options.reservationTtlMs ?? DEFAULT_RESERVATION_TTL_MS;
    this.now = options.now ?? (() => Date.now());
    this.newId = options.newId ?? (() => randomUUID());
    if (this.maxLedgerEntries <= 0 || this.maxReservations <= 0) {
      throw new SpendControlError("configuration_invalid", "Spend tracker limits must be positive.");
    }
  }

  /** Drops expired reservations. Active streams keep a hold until they settle or time out. */
  private purgeExpired(now = this.now()): void {
    for (const [id, reservation] of this.reservations) {
      if (reservation.expiresAt !== null && reservation.expiresAt <= now) {
        this.reservations.delete(id);
      }
    }
  }

  /** Sums confirmed entries for one asset, optionally since an inclusive timestamp. */
  spent(asset: string, since?: number): bigint {
    let total = 0n;
    for (const entry of this.entries) {
      if (entry.asset !== asset) continue;
      if (since !== undefined && entry.at < since) continue;
      total += entry.atomicAmount;
    }
    return total;
  }

  /** Sums active reservations for one asset. Reserved funds are unavailable to other sessions. */
  pending(asset?: string): bigint {
    this.purgeExpired();
    let total = 0n;
    for (const reservation of this.reservations.values()) {
      if (asset !== undefined && reservation.asset !== asset) continue;
      total += reservation.atomicAmount;
    }
    return total;
  }

  reservation(reservationId: string): Reservation | null {
    this.purgeExpired();
    const reservation = this.reservations.get(reservationId);
    return reservation ? copyReservation(reservation) : null;
  }

  /** Holds the full payment amount before signing. */
  reserve(input: ReserveInput): Reservation {
    if (input.atomicAmount <= 0n) {
      throw new SpendControlError("amount_unparseable", "Reservation must be positive.", {
        attempted: input.atomicAmount.toString(),
      });
    }
    const now = this.now();
    this.purgeExpired(now);
    if (this.reservations.size >= this.maxReservations) {
      throw new SpendControlError("ledger_capacity_exceeded", "Too many pending reservations.");
    }
    const reservation: Reservation = {
      id: this.newId(),
      atomicAmount: input.atomicAmount,
      asset: input.asset,
      network: input.network,
      payTo: input.payTo,
      createdAt: now,
      expiresAt: input.expiresAt === undefined ? now + this.reservationTtlMs : input.expiresAt,
    };
    this.reservations.set(reservation.id, reservation);
    return copyReservation(reservation);
  }

  /** Releases a hold when no payment was sent or when a session closes with zero delivered units. */
  release(reservationId: string): boolean {
    return this.reservations.delete(reservationId);
  }

  /** Confirms actual spend for a reservation and releases the unused remainder. */
  capture(reservationId: string, actualAmount: bigint): LedgerEntry | null {
    this.purgeExpired();
    const reservation = this.reservations.get(reservationId);
    if (!reservation) {
      throw new SpendControlError("reservation_not_found", `No reservation with id ${reservationId}.`);
    }
    if (actualAmount < 0n || actualAmount > reservation.atomicAmount) {
      throw new SpendControlError(
        "configuration_invalid",
        `Capture ${actualAmount} is outside the reserved amount ${reservation.atomicAmount}.`,
        { attempted: actualAmount.toString(), limit: reservation.atomicAmount.toString() },
      );
    }
    if (actualAmount > 0n && this.entries.length >= this.maxLedgerEntries) {
      throw new SpendControlError("ledger_capacity_exceeded", "Spend ledger is full.");
    }
    this.reservations.delete(reservationId);
    if (actualAmount === 0n) return null;
    const entry: LedgerEntry = {
      atomicAmount: actualAmount,
      asset: reservation.asset,
      network: reservation.network,
      payTo: reservation.payTo,
      at: this.now(),
    };
    this.entries.push(entry);
    this.store.append(entry);
    return copyEntry(entry);
  }

  /** Returns a copy of the confirmed ledger. */
  allEntries(): LedgerEntry[] {
    return this.entries.map(copyEntry);
  }
}
