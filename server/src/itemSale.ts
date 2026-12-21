/** One fixed price item purchase: cumulative commitment, optional on-chain claim, settlement view. */

import type { ChannelSettler } from "./channelSettle.js";
import { ONCHAIN_NOTE, SIMULATED_NOTE } from "./demoSupport.js";
import type { CommitmentSigner } from "./meteredSession.js";
import type { CommitmentView, SettlementView } from "./types.js";

export class SettlementFailedError extends Error {
  constructor() {
    super("The channel settlement failed. Nothing was delivered.");
    this.name = "SettlementFailedError";
  }
}

export type ItemSaleInput = {
  paymentId: string;
  itemId: string;
  priceUnits: bigint;
};

export type ItemSaleDeps = {
  channelAddress: string;
  settler: ChannelSettler | null;
  /** Channel-wide amount already signed before this purchase. */
  committedUnits: bigint;
  signer: CommitmentSigner;
};

export type ItemSale = {
  amountUnits: bigint;
  commitment: CommitmentView;
  settlement: SettlementView;
};

/**
 * Signs the new channel-wide cumulative amount for one item purchase and claims
 * it on the channel contract when a settler is configured. A claim failure
 * throws SettlementFailedError, so the caller can release its wallet reservation.
 */
export async function settleItemSale(deps: ItemSaleDeps, input: ItemSaleInput): Promise<ItemSale> {
  const amountUnits = deps.committedUnits + input.priceUnits;
  const signed = deps.signer(amountUnits);
  const commitment: CommitmentView = {
    amountUnits: signed.amountUnits.toString(),
    signature: signed.signature,
  };
  const claim = deps.settler
    ? await claimItem(deps.settler, deps.channelAddress, amountUnits, signed.signature)
    : null;
  return {
    amountUnits,
    commitment,
    settlement: {
      mode: claim ? "onchain" : "simulated",
      txHash: claim?.txHash ?? null,
      ledger: null,
      closeEffectiveAtLedger: null,
      note: claim ? ONCHAIN_NOTE : SIMULATED_NOTE,
    },
  };
}

async function claimItem(
  settler: ChannelSettler,
  channel: string,
  amount: bigint,
  signature: string,
): Promise<{ txHash: string }> {
  try {
    return await settler.claim({ channel, amount, signature });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    process.stderr.write(`item settlement failed: ${reason}\n`);
    throw new SettlementFailedError();
  }
}
