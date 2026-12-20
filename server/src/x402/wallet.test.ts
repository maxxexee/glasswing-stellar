import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";

import { assertRequirementAllowed, resolveSpendControls } from "./policy.js";
import { JsonSpendStore, MemorySpendStore } from "./spendStore.js";
import { GLASSWING_SCHEME, SpendControlError, type PaymentRequirement } from "./types.js";
import { AgentWallet, AgentWalletRegistry } from "./wallet.js";

const ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const NETWORK = "stellar:testnet";
const PAYEE = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey();
const ADDRESS = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 5)).publicKey();
const OTHER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 6)).publicKey();
const HOUR_MS = 3_600_000;
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function requirement(overrides: Partial<PaymentRequirement> = {}): PaymentRequirement {
  return {
    scheme: GLASSWING_SCHEME,
    network: NETWORK,
    amount: "100",
    asset: ASSET,
    payTo: PAYEE,
    maxTimeoutSeconds: 60,
    extra: {},
    ...overrides,
  };
}

type WalletOptions = {
  limit?: string;
  perPayment?: string;
  window?: string | number;
  now?: () => number;
  store?: MemorySpendStore | JsonSpendStore;
  onApproachingLimit?: (spent: bigint, limit: bigint, asset: string, threshold: number) => void;
};

function makeWallet(options: WalletOptions = {}): AgentWallet {
  const now = options.now ?? (() => 0);
  const controls = resolveSpendControls({
    maxAmountPerPayment: { atomic: options.perPayment ?? "1000", asset: ASSET },
    maxCumulativeSpend: { atomic: options.limit ?? "1000", asset: ASSET },
    maxCumulativeSpendWindow: options.window ?? "24h",
    allowedNetworks: [NETWORK],
    allowedAssets: [ASSET],
    allowedPayees: [PAYEE],
    approachingLimitThresholds: [0.8, 0.95],
  });
  return new AgentWallet({
    id: "wallet-1",
    name: "agent-wallet",
    address: ADDRESS,
    controls,
    trackerOptions: { store: options.store ?? new MemorySpendStore(), now },
    now,
    onApproachingLimit: options.onApproachingLimit,
  });
}

function spend(wallet: AgentWallet, amount: string, actual = amount): string {
  const { reservationId } = wallet.authorizeSession(requirement({ amount }));
  wallet.capture(reservationId, BigInt(actual));
  return reservationId;
}

function errorCode(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    if (error instanceof SpendControlError) return error.code;
    throw error;
  }
  throw new Error("expected a SpendControlError");
}

describe("agent wallet saved limits", () => {
  it("refuses to start without an explicit cumulative limit", () => {
    const controls = resolveSpendControls({
      maxAmountPerPayment: { atomic: "100", asset: ASSET },
    });
    expect(() =>
      new AgentWallet({
        id: "wallet-1",
        name: "agent-wallet",
        address: ADDRESS,
        controls,
        now: () => 0,
      }),
    ).toThrowError(SpendControlError);
  });

  it("blocks disallowed networks, assets, and payees before signing", () => {
    const wallet = makeWallet();
    expect(errorCode(() => wallet.authorizeSession(requirement({ network: "stellar:pubnet" })))).toBe(
      "network_not_allowed",
    );
    expect(errorCode(() => wallet.authorizeSession(requirement({ asset: "COTHER" })))).toBe(
      "asset_not_allowed",
    );
    expect(errorCode(() => wallet.authorizeSession(requirement({ payTo: OTHER })))).toBe(
      "payee_not_allowed",
    );
  });

  it("blocks a payment above the per-payment cap and an oversized timeout", () => {
    const wallet = makeWallet({ perPayment: "100" });
    const controls = resolveSpendControls({
      maxAmountPerPayment: { atomic: "100", asset: ASSET },
      maxCumulativeSpend: { atomic: "1000", asset: ASSET },
      maxCumulativeSpendWindow: "24h",
      allowedNetworks: [NETWORK],
      allowedAssets: [ASSET],
      allowedPayees: [PAYEE],
    });
    expect(errorCode(() => assertRequirementAllowed(controls, requirement({ amount: "101" })))).toBe(
      "per_payment_cap",
    );
    expect(errorCode(() => wallet.authorizeSession(requirement({ amount: "101" })))).toBe(
      "per_payment_cap",
    );
    expect(errorCode(() => wallet.authorizeSession(requirement({ maxTimeoutSeconds: 3601 })))).toBe(
      "max_timeout_exceeded",
    );
    expect(errorCode(() => wallet.authorizeSession(requirement({ amount: "abc" })))).toBe(
      "amount_unparseable",
    );
  });

  it("requires the payment asset to match the saved budget asset", () => {
    const controls = resolveSpendControls({
      maxAmountPerPayment: { atomic: "1000" },
      maxCumulativeSpend: { atomic: "1000", asset: ASSET },
      maxCumulativeSpendWindow: "24h",
      allowedNetworks: [NETWORK],
      allowedAssets: [],
      allowedPayees: [PAYEE],
    });
    const wallet = new AgentWallet({
      id: "wallet-1",
      name: "agent-wallet",
      address: ADDRESS,
      controls,
      now: () => 0,
    });
    expect(errorCode(() => wallet.authorizeSession(requirement({ asset: "COTHER" })))).toBe(
      "asset_not_allowed",
    );
  });
});

describe("reservations and rolling spend", () => {
  it("reserves the full session amount and blocks a second session", () => {
    const wallet = makeWallet();
    const first = wallet.authorizeSession(requirement({ amount: "600" }));
    expect(first.atomicAmount).toBe(600n);
    expect(wallet.summary().pending).toBe(600n);
    expect(wallet.summary().remaining).toBe(400n);
    expect(errorCode(() => wallet.authorizeSession(requirement({ amount: "500" })))).toBe(
      "cumulative_cap",
    );
    expect(wallet.release(first.reservationId)).toBe(true);
    expect(wallet.summary().pending).toBe(0n);
    expect(wallet.authorizeSession(requirement({ amount: "500" })).atomicAmount).toBe(500n);
  });

  it("captures delivered spend once and releases the rest of the hold", () => {
    const wallet = makeWallet();
    const { reservationId } = wallet.authorizeSession(requirement({ amount: "600" }));
    const result = wallet.capture(reservationId, 250n);
    expect(result.released).toBe(350n);
    expect(result.spentInWindow).toBe(250n);
    expect(wallet.summary().pending).toBe(0n);
    expect(wallet.summary().remaining).toBe(750n);
    expect(wallet.summary().ledger).toHaveLength(1);
    expect(wallet.summary().ledger[0]?.atomicAmount).toBe(250n);
    expect(errorCode(() => wallet.capture(reservationId, 0n))).toBe("reservation_not_found");
    expect(wallet.summary().ledger).toHaveLength(1);
  });

  it("drops spend only after the rolling window passes, inclusive boundary", () => {
    let clock = 1_000;
    const wallet = makeWallet({ limit: "1000", perPayment: "1000", now: () => clock });
    spend(wallet, "600");
    clock += 24 * HOUR_MS;
    expect(errorCode(() => wallet.authorizeSession(requirement({ amount: "500" })))).toBe(
      "cumulative_cap",
    );
    clock += 1;
    expect(wallet.authorizeSession(requirement({ amount: "500" })).atomicAmount).toBe(500n);
  });

  it("fires approaching-limit callbacks once per threshold", () => {
    const fired: number[] = [];
    const wallet = makeWallet({
      limit: "1000",
      perPayment: "1000",
      onApproachingLimit: (_spent, _limit, _asset, threshold) => fired.push(threshold),
    });
    spend(wallet, "800");
    expect(fired).toEqual([0.8]);
    spend(wallet, "150");
    expect(fired).toEqual([0.8, 0.95]);
    spend(wallet, "20");
    expect(fired).toEqual([0.8, 0.95]);
    expect(wallet.summary().remaining).toBe(30n);
  });

  it("persists the ledger across wallet recreation with a JSON store", () => {
    const dir = mkdtempSync(join(tmpdir(), "glasswing-spend-"));
    tempDirs.push(dir);
    const path = join(dir, "spend.json");
    const first = makeWallet({ store: new JsonSpendStore(path), now: () => 1_000 });
    spend(first, "600");
    const second = makeWallet({ store: new JsonSpendStore(path), now: () => 2_000 });
    expect(second.summary().spentInWindow).toBe(600n);
    expect(errorCode(() => second.authorizeSession(requirement({ amount: "500" })))).toBe(
      "cumulative_cap",
    );
  });

  it("refuses wallets with no saved policy in the registry", () => {
    const wallet = makeWallet();
    const registry = new AgentWalletRegistry();
    registry.register(wallet);
    expect(registry.require(ADDRESS)).toBe(wallet);
    expect(errorCode(() => registry.require(OTHER))).toBe("wallet_not_configured");
  });
});
