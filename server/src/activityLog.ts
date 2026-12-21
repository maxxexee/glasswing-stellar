/** Bounded payment activity rows for the demo channel. */

import type { ItemSale } from "./itemSale.js";
import type { UnitGrant } from "./meteredSession.js";
import { formatUnits } from "./metering.js";
import type { BillingMode, StreamRow } from "./types.js";

const ROW_LIMIT = 240;

export class ActivityLog {
  private readonly rows: StreamRow[];
  private readonly decimals: number;
  private readonly now: () => Date;

  constructor(decimals: number, now: () => Date, initial: readonly StreamRow[] = []) {
    this.decimals = decimals;
    this.now = now;
    this.rows = initial.slice(-ROW_LIMIT).map((row) => ({ ...row }));
  }

  /** Appends one delivered token or second with its channel-wide cumulative total. */
  recordUnit(sessionId: string, billingMode: BillingMode, grant: UnitGrant): void {
    this.push({
      id: `${sessionId}:${grant.index}`,
      sessionId,
      billingMode,
      unitIndex: grant.index,
      units: grant.index,
      cumulativeUsdc: formatUnits(grant.committedUnits, this.decimals),
      signature: grant.commitment.signature,
      createdAt: this.now().toISOString(),
    });
  }

  /** Appends one fixed price item purchase row. */
  recordItem(input: { paymentId: string; itemId: string }, sale: ItemSale): void {
    this.push({
      id: `item:${input.paymentId}`,
      sessionId: input.paymentId,
      billingMode: "item",
      unitIndex: 1,
      units: 1,
      itemId: input.itemId,
      cumulativeUsdc: formatUnits(sale.amountUnits, this.decimals),
      signature: sale.commitment.signature,
      createdAt: this.now().toISOString(),
    });
  }

  /** Newest first, capped at limit. */
  recent(limit: number): StreamRow[] {
    return this.rows.slice(-limit).reverse();
  }

  /** Copy of the rows in add order for persistence. */
  snapshot(): StreamRow[] {
    return this.rows.map((row) => ({ ...row }));
  }

  private push(row: StreamRow): void {
    this.rows.push(row);
    if (this.rows.length > ROW_LIMIT) this.rows.splice(0, this.rows.length - ROW_LIMIT);
  }
}
