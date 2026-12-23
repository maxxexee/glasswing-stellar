import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { buildCommitmentXdr, signCommitment, verifyCommitment } from "./commitment.js";
import {
  MeteredSession,
  type CommitmentSigner,
  type SessionSnapshot,
  type SessionOptions,
  type UnitSource,
} from "./meteredSession.js";

const CHANNEL = "CDRJSTGTQ235SGDLWYCFNPQABBMKV2Z6TKXXNDQRE5UG2VMPARYZ6DUX";
const KEY = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 11));
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight"];
const SECONDS = ["first second ", "second second ", "third second ", "fourth second "];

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
    billingMode: "token",
    units: WORDS,
    pricePerUnitUnits: 100n,
    budgetUnits: 500n,
    signer,
    now: () => new Date("2026-12-19T12:00:00.000Z"),
    ...overrides,
  });
}

function openSecond(overrides: Partial<SessionOptions> = {}): MeteredSession {
  return open({
    billingMode: "second",
    units: SECONDS,
    pricePerUnitUnits: 400n,
    budgetUnits: 1_200n,
    ...overrides,
  });
}

function liveSource(units: string[], onClose?: () => void): UnitSource {
  let index = 0;
  return {
    total: null,
    async next() {
      const unit = units[index];
      index += 1;
      return unit ?? null;
    },
    close: onClose ?? (() => {}),
  };
}

describe("metered session", () => {
  it("opens with a valid zero commitment", () => {
    const session = open();
    const snapshot = session.snapshot();
    expect(snapshot.phase).toBe("streaming");
    expect(snapshot.billingMode).toBe("token");
    expect(snapshot.latestCommitment.amountUnits).toBe(0n);
    expect(verifies(snapshot)).toBe(true);
    expect(session.maxUnits).toBe(5);
  });

  it("signs one cumulative commitment per delivered token", async () => {
    const session = open();
    for (let index = 1; index <= 3; index += 1) {
      const grant = await session.nextUnit();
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

  it("stops at the session budget and settles the last paid token", async () => {
    const session = open();
    const grants = [];
    let grant = await session.nextUnit();
    while (grant) {
      grants.push(grant);
      grant = await session.nextUnit();
    }
    expect(grants).toHaveLength(5);
    expect(grants.at(-1)?.committedUnits).toBe(500n);
    expect(session.snapshot().phase).toBe("budget_exhausted");
    expect(await session.nextUnit()).toBeNull();

    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.phase).toBe("settled");
    expect(settled.outcome).toBe("budget_exhausted");
    expect(settled.committedUnits).toBe(500n);
    expect(settled.settlement?.mode).toBe("simulated");
    expect(settled.settlement?.txHash).toBeNull();
  });

  it("pays only for delivered tokens after a walk away", async () => {
    const session = open();
    await session.nextUnit();
    await session.nextUnit();
    session.walkAway();
    expect(session.snapshot().phase).toBe("walked_away");
    expect(await session.nextUnit()).toBeNull();

    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.phase).toBe("settled");
    expect(settled.outcome).toBe("walked_away");
    expect(settled.unitsDelivered).toBe(2);
    expect(settled.committedUnits).toBe(200n);
    expect(verifies(settled)).toBe(true);
  });

  it("settling a live session stops it and charges delivered tokens", async () => {
    const session = open();
    await session.nextUnit();
    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.phase).toBe("settled");
    expect(settled.outcome).toBe("walked_away");
    expect(settled.unitsDelivered).toBe(1);
    expect(settled.committedUnits).toBe(100n);
    expect(await session.nextUnit()).toBeNull();
  });

  it("ends on its own when all tokens fit in the budget", async () => {
    const session = open({ units: ["only", "two"], budgetUnits: 500n });
    expect((await session.nextUnit())?.index).toBe(1);
    expect((await session.nextUnit())?.index).toBe(2);
    expect(await session.nextUnit()).toBeNull();
    expect(session.snapshot().phase).toBe("ended");
    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.outcome).toBe("completed");
    expect(settled.unitsDelivered).toBe(2);
    expect(settled.committedUnits).toBe(200n);
  });

  it("keeps the first settlement on repeated calls", async () => {
    const session = open();
    await session.nextUnit();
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

  it("adds the channel base amount to every signed commitment", async () => {
    const session = open({ baseUnits: 700n });
    expect(session.snapshot().latestCommitment.amountUnits).toBe(700n);
    const grant = await session.nextUnit();
    expect(grant?.committedUnits).toBe(100n);
    expect(grant?.commitment.amountUnits).toBe(800n);
    expect(verifies(session.snapshot())).toBe(true);
    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.committedUnits).toBe(100n);
    expect(settled.latestCommitment.amountUnits).toBe(800n);
  });

  it("rejects a zero price and an empty unit list", () => {
    expect(() => open({ pricePerUnitUnits: 0n })).toThrow(RangeError);
    expect(() => open({ units: [] })).toThrow(RangeError);
  });

  it("rejects a signer that returns the wrong amount", async () => {
    const wrong: CommitmentSigner = (amountUnits) =>
      amountUnits === 0n ? signer(0n) : { amountUnits: 1n, signature: "00" };
    const session = open({ signer: wrong });
    await expect(session.nextUnit()).rejects.toThrow(RangeError);
  });

  it("meters per-second units at the per-second price", async () => {
    const session = openSecond();
    expect(session.snapshot().billingMode).toBe("second");
    expect(session.maxUnits).toBe(3);
    for (let index = 1; index <= 3; index += 1) {
      const grant = await session.nextUnit();
      expect(grant?.index).toBe(index);
      expect(grant?.text).toBe(SECONDS[index - 1]);
      expect(grant?.committedUnits).toBe(BigInt(index) * 400n);
    }
    expect(await session.nextUnit()).toBeNull();
    expect(session.snapshot().phase).toBe("budget_exhausted");
    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.unitsDelivered).toBe(3);
    expect(settled.committedUnits).toBe(1_200n);
    expect(verifies(settled)).toBe(true);
  });

  it("pays only for delivered seconds after a walk away", async () => {
    const session = openSecond({ budgetUnits: 2_000n });
    await session.nextUnit();
    await session.nextUnit();
    session.walkAway();
    const settled = session.settle({ txHash: null, ledger: null, closeEffectiveAtLedger: null, note: "sim" });
    expect(settled.outcome).toBe("walked_away");
    expect(settled.unitsDelivered).toBe(2);
    expect(settled.committedUnits).toBe(800n);
  });

  it("streams from an async source with unknown total and closes it at the budget", async () => {
    let closed = false;
    const session = open({
      units: undefined,
      source: liveSource(["alpha ", "beta ", "gamma ", "delta "], () => {
        closed = true;
      }),
      budgetUnits: 200n,
    });
    expect(session.snapshot().totalUnits).toBeNull();
    expect(session.maxUnits).toBe(2);
    expect((await session.nextUnit())?.text).toBe("alpha ");
    expect((await session.nextUnit())?.text).toBe("beta ");
    expect(await session.nextUnit()).toBeNull();
    expect(session.snapshot().phase).toBe("budget_exhausted");
    expect(closed).toBe(true);
  });

  it("ends a live source when the model output finishes", async () => {
    const session = open({
      units: undefined,
      source: liveSource(["one ", "two "]),
      budgetUnits: 500n,
    });
    expect((await session.nextUnit())?.text).toBe("one ");
    expect((await session.nextUnit())?.text).toBe("two ");
    expect(await session.nextUnit()).toBeNull();
    expect(session.snapshot().phase).toBe("ended");
    expect(session.snapshot().totalUnits).toBeNull();
  });
});
