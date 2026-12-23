import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { ChannelSettler } from "./channelSettle.js";
import { loadConfig } from "./config.js";
import { DemoGateway } from "./demoService.js";

function fakeSettler(withdrawn = 0n) {
  const claims: Array<{ amount: bigint }> = [];
  const settler: ChannelSettler = {
    async claim(input) {
      claims.push(input);
      return { txHash: "ab".repeat(32) };
    },
    withdrawn: async () => withdrawn,
  };
  return { settler, claims };
}

describe("durable demo state", () => {
  it("restores settled views, receipts, rows, and channel total from the state file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "glasswing-state-"));
    const statePath = join(dir, "state.json");
    try {
      const fake = fakeSettler();
      const config = loadConfig({
        DEMO_TOKEN_INTERVAL_MS: "0",
        DEMO_BUDGET_USDC: "0.02",
        PRICE_PER_TOKEN_USDC: "0.0001",
        DEMO_STATE_PATH: statePath,
      });
      const first = new DemoGateway(config, { settler: fake.settler });
      const challenge = await first.startSession("explain");
      if (!challenge) throw new Error("expected session");
      await first.nextChunk(challenge.sessionId);
      const receipt = await first.settle(challenge.sessionId);
      await first.settleItem({ paymentId: "item-1", itemId: "x402-headers", priceUnits: 20000n });
      const claims = fake.claims.length;

      const restored = new DemoGateway(config, { settler: fake.settler });
      expect(restored.sessionView(challenge.sessionId)?.settlement?.txHash).toBe(
        receipt?.receipt.settlement.txHash,
      );
      const repeat = await restored.settle(challenge.sessionId);
      expect(repeat?.receipt.id).toBe(challenge.sessionId);
      expect(fake.claims).toHaveLength(claims);

      const rows = await restored.streams(restored.channelAddress, 10);
      expect(rows[0]?.billingMode).toBe("item");
      expect(rows[0]?.itemId).toBe("x402-headers");
      expect(rows.filter((row) => row.billingMode === "token")).toHaveLength(1);
      const channel = await restored.get(restored.channelAddress);
      expect(channel?.committedUsdc).toBe("0.0001");
      expect(channel?.withdrawnUsdc).toBe("0.0001");
      expect(channel?.leftUsdc).toBe("0.0199");
      expect(channel?.units).toBe(1);
      expect(JSON.parse(readFileSync(statePath, "utf8")).version).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the latest session view when the on-chain channel total is above the session budget", async () => {
    const dir = mkdtempSync(join(tmpdir(), "glasswing-state-"));
    const statePath = join(dir, "state.json");
    try {
      const fake = fakeSettler(500000n);
      const config = loadConfig({
        DEMO_TOKEN_INTERVAL_MS: "0",
        DEMO_BUDGET_USDC: "0.02",
        PRICE_PER_TOKEN_USDC: "0.0001",
        DEMO_STATE_PATH: statePath,
      });
      const first = new DemoGateway(config, { settler: fake.settler });
      const challenge = await first.startSession("explain");
      if (!challenge) throw new Error("expected session");
      await first.nextChunk(challenge.sessionId);
      await first.settle(challenge.sessionId);

      const restored = new DemoGateway(config, { settler: fake.settler });
      const channel = await restored.get(restored.channelAddress);
      expect(channel?.committedUsdc).toBe("0.0001");
      expect(channel?.leftUsdc).toBe("0.0199");
      expect(channel?.units).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resets saved state when the configured channel address changes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "glasswing-state-"));
    const statePath = join(dir, "state.json");
    try {
      const oldChannel = "CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT";
      const newChannel = "CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED";
      const base = {
        DEMO_TOKEN_INTERVAL_MS: "0",
        DEMO_BUDGET_USDC: "0.02",
        PRICE_PER_TOKEN_USDC: "0.0001",
        DEMO_STATE_PATH: statePath,
      };
      const first = new DemoGateway(loadConfig({ ...base, CHANNEL_CONTRACT: oldChannel }), {
        settler: fakeSettler().settler,
      });
      const challenge = await first.startSession("explain");
      if (!challenge) throw new Error("expected session");
      await first.nextChunk(challenge.sessionId);
      await first.settle(challenge.sessionId);
      await first.settleItem({ paymentId: "old-item", itemId: "x402-headers", priceUnits: 20000n });
      expect(JSON.parse(readFileSync(statePath, "utf8")).channelAddress).toBe(oldChannel);

      const fake = fakeSettler(5000n);
      const restored = new DemoGateway(loadConfig({ ...base, CHANNEL_CONTRACT: newChannel }), {
        settler: fake.settler,
      });
      expect(restored.sessionView(challenge.sessionId)).toBeNull();
      expect((await restored.streams(newChannel, 10)).length).toBe(0);
      const next = await restored.startSession("explain");
      if (!next) throw new Error("expected session");
      await restored.nextChunk(next.sessionId);
      await restored.settle(next.sessionId);
      expect(fake.claims[0]?.amount).toBe(6000n);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a state file that is not valid JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "glasswing-state-"));
    const statePath = join(dir, "state.json");
    try {
      writeFileSync(statePath, "{not json", "utf8");
      const config = loadConfig({ DEMO_STATE_PATH: statePath });
      expect(() => new DemoGateway(config)).toThrow(/not valid JSON/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
