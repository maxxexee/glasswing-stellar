import {
  Address,
  Keypair,
  Networks,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

import type { Network } from "./types.js";

/** Domain separator for one-way-channel commitments. Matches symbol_short!("chancmmt") in the contract. */
export const COMMITMENT_DOMAIN = "chancmmt";

const NETWORK_PASSPHRASE: Record<Network, string> = {
  local: "Standalone Network ; February 2017",
  testnet: Networks.TESTNET,
  mainnet: Networks.PUBLIC,
};

/** A commitment binds one channel, one cumulative amount in base units, and one network. */
export type CommitmentFields = {
  channel: string;
  amount: bigint;
  network: Network;
};

export type DecodedCommitment = {
  domain: string;
  channel: string;
  amount: bigint;
  network: Buffer;
};

/** 32 byte network id, the same value Soroban puts in the Commitment map. */
export function networkId(network: Network): Buffer {
  return hash(Buffer.from(NETWORK_PASSPHRASE[network]));
}

function mapEntry(key: string, value: xdr.ScVal): xdr.ScMapEntry {
  return new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: value });
}

/**
 * Builds the XDR ScVal::Map the channel contract hashes and checks.
 * Keys are sorted alphabetically: amount, channel, domain, network.
 * Returns the exact bytes the commitment key signs.
 */
export function buildCommitmentXdr(fields: CommitmentFields): Buffer {
  if (fields.amount < 0n) throw new RangeError("commitment amount must not be negative");
  const entries = [
    mapEntry("amount", nativeToScVal(fields.amount, { type: "i128" })),
    mapEntry("channel", new Address(fields.channel).toScVal()),
    mapEntry("domain", nativeToScVal(COMMITMENT_DOMAIN, { type: "symbol" })),
    mapEntry("network", xdr.ScVal.scvBytes(networkId(fields.network))),
  ];
  return xdr.ScVal.scvMap(entries).toXDR();
}

/** Signs commitment bytes with a Stellar secret seed. Returns the 64 byte signature as hex. */
export function signCommitment(secretSeed: string, payload: Buffer): string {
  return Keypair.fromSecret(secretSeed).sign(payload).toString("hex");
}

/** Verifies a hex signature against a Stellar account public key (G...) and commitment bytes. */
export function verifyCommitment(publicKey: string, payload: Buffer, signatureHex: string): boolean {
  if (!/^[0-9a-f]{128}$/i.test(signatureHex)) return false;
  try {
    return Keypair.fromPublicKey(publicKey).verify(payload, Buffer.from(signatureHex, "hex"));
  } catch {
    return false;
  }
}

/** Decodes commitment XDR back to fields. Throws when the bytes are not a commitment map. */
export function decodeCommitment(payload: Buffer): DecodedCommitment {
  const native: unknown = scValToNative(xdr.ScVal.fromXDR(payload));
  if (typeof native !== "object" || native === null || Array.isArray(native)) {
    throw new RangeError("commitment XDR did not decode to a map");
  }
  const record = native as Record<string, unknown>;
  const { domain, channel, amount, network } = record;
  if (typeof domain !== "string" || typeof channel !== "string" || typeof amount !== "bigint") {
    throw new RangeError("commitment XDR is missing a typed field");
  }
  if (!(network instanceof Uint8Array)) throw new RangeError("commitment XDR has no network id");
  return { domain, channel, amount, network: Buffer.from(network) };
}
