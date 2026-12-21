/** Deterministic demo addresses and support types for the in-memory gateway. */

import { StrKey, hash } from "@stellar/stellar-sdk";

import type { MeteredSession } from "./meteredSession.js";
import type { BillingMode, Network } from "./types.js";

export const SIMULATED_NOTE =
  "Simulated close. No on-chain settlement was made. This receipt is not an on-chain transaction.";

export const ONCHAIN_NOTE =
  "Settled on chain. The channel contract paid the merchant the delivered amount.";

export type SessionEntry = {
  engine: MeteredSession;
  presetId: string;
  billingMode: BillingMode;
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
