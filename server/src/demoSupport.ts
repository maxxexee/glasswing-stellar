/** Deterministic demo addresses and support types for the in-memory gateway. */

import { StrKey, hash } from "@stellar/stellar-sdk";

import type { MeteredSession } from "./meteredSession.js";
import type { Network } from "./types.js";

export const SIMULATED_NOTE =
  "Simulated close. No channel contract is deployed yet. This receipt is not an on-chain transaction.";

export type SessionEntry = {
  engine: MeteredSession;
  presetId: string;
  createdAt: string;
};

export function deriveContract(network: Network): string {
  return StrKey.encodeContract(hash(Buffer.from(`glasswing-demo-channel:${network}`)));
}

export function deriveAccount(role: string): string {
  return StrKey.encodeEd25519PublicKey(hash(Buffer.from(`glasswing-demo-${role}`)));
}
