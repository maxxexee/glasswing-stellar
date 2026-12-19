import { Keypair, Networks, hash } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import {
  buildCommitmentXdr,
  decodeCommitment,
  networkId,
  signCommitment,
  verifyCommitment,
} from "./commitment.js";

const CHANNEL = "CDRJSTGTQ235SGDLWYCFNPQABBMKV2Z6TKXXNDQRE5UG2VMPARYZ6DUX";
const KEY = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9));

describe("chancmmt commitment encoding", () => {
  it("decodes to the four contract fields", () => {
    const payload = buildCommitmentXdr({ channel: CHANNEL, amount: 1234n, network: "testnet" });
    const decoded = decodeCommitment(payload);
    expect(decoded.domain).toBe("chancmmt");
    expect(decoded.channel).toBe(CHANNEL);
    expect(decoded.amount).toBe(1234n);
    expect(decoded.network.equals(networkId("testnet"))).toBe(true);
  });

  it("uses the testnet passphrase hash as network id", () => {
    const expected = hash(Buffer.from(Networks.TESTNET));
    expect(networkId("testnet").equals(expected)).toBe(true);
    expect(networkId("testnet").equals(networkId("mainnet"))).toBe(false);
  });

  it("signs and verifies with a Stellar keypair", () => {
    const payload = buildCommitmentXdr({ channel: CHANNEL, amount: 500n, network: "testnet" });
    const signature = signCommitment(KEY.secret(), payload);
    expect(signature).toMatch(/^[0-9a-f]{128}$/);
    expect(verifyCommitment(KEY.publicKey(), payload, signature)).toBe(true);
  });

  it("rejects a tampered amount, a wrong key, and a malformed signature", () => {
    const payload = buildCommitmentXdr({ channel: CHANNEL, amount: 500n, network: "testnet" });
    const signature = signCommitment(KEY.secret(), payload);
    const other = buildCommitmentXdr({ channel: CHANNEL, amount: 501n, network: "testnet" });
    const otherKey = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 10));
    expect(verifyCommitment(KEY.publicKey(), other, signature)).toBe(false);
    expect(verifyCommitment(otherKey.publicKey(), payload, signature)).toBe(false);
    expect(verifyCommitment(KEY.publicKey(), payload, "not-hex")).toBe(false);
    expect(verifyCommitment("not-a-key", payload, signature)).toBe(false);
  });

  it("binds the commitment to the network", () => {
    const testnet = buildCommitmentXdr({ channel: CHANNEL, amount: 500n, network: "testnet" });
    const mainnet = buildCommitmentXdr({ channel: CHANNEL, amount: 500n, network: "mainnet" });
    expect(testnet.equals(mainnet)).toBe(false);
  });

  it("rejects negative amounts and bad payloads", () => {
    expect(() => buildCommitmentXdr({ channel: CHANNEL, amount: -1n, network: "testnet" })).toThrow(RangeError);
    expect(() => decodeCommitment(Buffer.from("not-xdr"))).toThrow();
  });
});
