import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { buildCommitmentXdr, signCommitment, verifyCommitment } from "./commitment.js";
import {
  MeteredSession,
  type CommitmentSigner,
  type SessionSnapshot,
  type SessionOptions,
} from "./meteredSession.js";

const CHANNEL = "CDRJSTGTQ235SGDLWYCFNPQABBMKV2Z6TKXXNDQRE5UG2VMPARYZ6DUX";
const KEY = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 11));
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight"];

const signer: CommitmentSigner = (amountUnits) => {
  const payload = buildCommitmentXdr({ channel: CHANNEL, amount: amountUnits, network: "testnet" });
  return { amountUnits, signature: signCommitment(KEY.secret(), payload) };
};

function verifies(snapshot: SessionSnapshot): boolean {
  const payload = buildCommitmentXdr({
    channel: CHANNEL,
    amount: snapshot.latestCommitment.amountUnits,
    network: "testnet",
  });
  return verifyCommitment(KEY.publicKey(), payload, snapshot.latestCommitment.signature);
}

function open(overrides: Partial<SessionOptions> = {}): MeteredSession {
  return new MeteredSession({
    id: "session-1",
    channelAddress: CHANNEL,
    network: "testnet",
    presetId: "explain",
    tokens: WORDS,
    pricePerTokenUnits: 100n,
    budgetUnits: 500n,
    signer,
    now: () => new Date("2026-12-19T12:00:00.000Z"),
    ...overrides,
  });
}

describe("metered session", () => {
  it("opens with a valid zero commitment", () => {
    const session = open();
    const snapshot = session.snapshot();
    expect(snapshot.phase).toBe("streaming");
    expect(snapshot.latestCommitment.amountUnits).toBe(0n);
    expect(verifies(snapshot)).toBe(true);
    expect(session.maxTokens).toBe(5);
  });

  it("signs one cumulative commitment per delivered token", () => {
    const session = open();
    for (let index = 1; index <= 3; index += 1) {
      const grant = session.nextToken();
      expect(grant?.index).toBe(index);
      expect(grant?.text).toBe(WORDS[index - 1]);
      expect(grant?.committedUnits).toBe(BigInt(index) * 100n);
      const payload = buildCommitmentXdr({
        channel: CHANNEL,
        amount: BigInt(index) * 100n,
        network: "testnet",
      });
      expect(verifyCommitment(KEY.publicKey(), payload, grant?.commitment.signature ?? "")).toBe(true);
    }
    expect(verifies(session.snapshot())).toBe(true);
    expect(session.snapshot().committedUnits).toBe(300n);
  });

  it("stops at the session budget and settles the last paid token", () => {
    const session = open();
    const grants = [];
    let grant = session.nextToken();
    while (grant) {
      grants.push(grant);
      grant = session.nextToken();
    }
    expect(grants).toHaveLength(5);
    expect(grants.at(-1)?.committedUnits).toBe(500n);
    expect(session.snapshot().phase).toBe("budget_exhausted");
    expect(session.nextToken()).toBeNull();

    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.phase).toBe("settled");
    expect(settled.outcome).toBe("budget_exhausted");
    expect(settled.committedUnits).toBe(500n);
    expect(settled.settlement?.mode).toBe("simulated");
    expect(settled.settlement?.txHash).toBeNull();
  });

  it("pays only for delivered tokens after a walk away", () => {
    const session = open();
    session.nextToken();
    session.nextToken();
    session.walkAway();
    expect(session.snapshot().phase).toBe("walked_away");
    expect(session.nextToken()).toBeNull();

    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.phase).toBe("settled");
    expect(settled.outcome).toBe("walked_away");
    expect(settled.tokensDelivered).toBe(2);
    expect(settled.committedUnits).toBe(200n);
    expect(verifies(settled)).toBe(true);
  });

  it("settling a live session stops it and charges delivered tokens", () => {
    const session = open();
    session.nextToken();
    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.phase).toBe("settled");
    expect(settled.outcome).toBe("walked_away");
    expect(settled.tokensDelivered).toBe(1);
    expect(settled.committedUnits).toBe(100n);
    expect(session.nextToken()).toBeNull();
  });

  it("ends on its own when all tokens fit in the budget", () => {
    const session = open({ tokens: ["only", "two"], budgetUnits: 500n });
    expect(session.nextToken()?.index).toBe(1);
    expect(session.nextToken()?.index).toBe(2);
    expect(session.nextToken()).toBeNull();
    expect(session.snapshot().phase).toBe("ended");
    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.outcome).toBe("completed");
    expect(settled.tokensDelivered).toBe(2);
    expect(settled.committedUnits).toBe(200n);
  });

  it("keeps the first settlement on repeated calls", () => {
    const session = open();
    session.nextToken();
    const first = session.settle({
      txHash: "abc123",
      ledger: 42,
      closeEffectiveAtLedger: 42,
      note: "onchain",
    });
    session.walkAway();
    const second = session.settle({
      txHash: null,
      ledger: null,
      closeEffectiveAtLedger: null,
      note: "second",
    });
    expect(first.settlement?.mode).toBe("onchain");
    expect(second.settlement?.txHash).toBe("abc123");
    expect(second.outcome).toBe("walked_away");
  });

  it("rejects a zero price and an empty token list", () => {
    expect(() => open({ pricePerTokenUnits: 0n })).toThrow(RangeError);
    expect(() => open({ tokens: [] })).toThrow(RangeError);
  });

  it("rejects a signer that returns the wrong amount", () => {
    const wrong: CommitmentSigner = (amountUnits) =>
      amountUnits === 0n ? signer(0n) : { amountUnits: 1n, signature: "00" };
    const session = open({ signer: wrong });
    expect(() => session.nextToken()).toThrow(RangeError);
  });
});
