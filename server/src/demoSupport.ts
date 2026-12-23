/** Deterministic demo addresses and support types for the in-memory gateway. */

import { StrKey, hash } from "@stellar/stellar-sdk";

import { buildCommitmentXdr, signCommitment, verifyCommitment } from "./commitment.js";
import type { CommitmentSigner, MeteredSession } from "./meteredSession.js";
import type { BillingMode, Network } from "./types.js";

export const SIMULATED_NOTE =
  "Simulated close. No on-chain settlement was made. This receipt is not an on-chain transaction.";

export const ONCHAIN_NOTE =
  "Settled on chain. The channel contract paid the merchant the delivered amount.";

export const DEMO_LABEL = "Demo inference channel";

export type SessionEntry = {
  engine: MeteredSession;
  presetId: string;
  billingMode: BillingMode;
  /** Delay between delivered units. Live model token streams use 0 to match generation. */
  intervalMs: number;
  createdAt: string;
  /** True when the stream must receive heartbeats to stay open. */
  heartbeatRequired: boolean;
  /** Epoch milliseconds after which the stream counts as walked away. */
  heartbeatDeadline: number | null;
};

export function deriveContract(network: Network): string {
  return StrKey.encodeContract(hash(Buffer.from(`glasswing-demo-channel:${network}`)));
}

export function deriveAccount(role: string): string {
  return StrKey.encodeEd25519PublicKey(hash(Buffer.from(`glasswing-demo-${role}`)));
}

/** Explorer page for a deployed channel contract on the given network. */
export function explorerContractUrl(network: Network, channelAddress: string): string {
  const net = network === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/contract/${channelAddress}`;
}

/** Explorer page for a settlement transaction on the given network. */
export function explorerTxUrl(network: Network, txHash: string): string {
  const net = network === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/tx/${txHash}`;
}

export type CommitmentSignerOptions = {
  channelAddress: string;
  network: Network;
  secret: string;
  publicKey: string;
};

/** Builds a signer that signs and locally verifies each channel commitment. */
export function createCommitmentSigner(options: CommitmentSignerOptions): CommitmentSigner {
  return (amountUnits) => {
    const payload = buildCommitmentXdr({
      channel: options.channelAddress,
      amount: amountUnits,
      network: options.network,
    });
    const signature = signCommitment(options.secret, payload);
    if (!verifyCommitment(options.publicKey, payload, signature)) {
      throw new Error("Generated commitment failed local verification.");
    }
    return { amountUnits, signature };
  };
}
