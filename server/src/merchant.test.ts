import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { merchantRecordMessage } from "./merchantRegistry.js";
import { closeHarnesses, startHarness, type Harness } from "./x402/httpHarness.js";

describe("merchant registry and chat", () => {
  let harness: Harness;
  const merchantKey = Keypair.random();
  const customKey = Keypair.random();

  beforeAll(async () => {
    harness = await startHarness({ MERCHANT_SECRET_KEY: merchantKey.secret() });
  });

  afterAll(async () => {
    await closeHarnesses();
  });

  it("lists a verified demo merchant record", async () => {
    const response = await fetch(`${harness.base}/api/merchants`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      merchants: Array<{ id: string; verified: boolean; payTo: string; proof: string }>;
    };
    expect(body.merchants).toHaveLength(1);
    expect(body.merchants[0]?.verified).toBe(true);
    expect(body.merchants[0]?.payTo).toBe(merchantKey.publicKey());
  });

  it("rejects a merchant record with an invalid proof", async () => {
    const response = await fetch(`${harness.base}/api/merchants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Fake merchant",
        url: "/api/x402/item?itemId=mpp-flow",
        payTo: customKey.publicKey(),
        asset: "USDC",
        priceUsdc: "0.002",
        signature: "not-a-signature",
      }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("invalid_merchant");
  });

  it("registers a signed merchant record", async () => {
    const record = {
      name: "Test reports",
      url: "/api/x402/item?itemId=mpp-flow",
      payTo: customKey.publicKey(),
      asset: "USDC",
      priceUsdc: "0.002",
      itemId: "mpp-flow",
      description: "Test report",
    };
    const signature = customKey.sign(Buffer.from(merchantRecordMessage(record), "utf8")).toString("base64");
    const response = await fetch(`${harness.base}/api/merchants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...record, signature }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { merchant: { name: string; verified: boolean } };
    expect(body.merchant.name).toBe("Test reports");
    expect(body.merchant.verified).toBe(true);
  });

  it("answers a matching chat request with a real 402 purchase", async () => {
    const response = await fetch(`${harness.base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Get me the item from Glasswing demo merchant" }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      reply: string;
      merchant: { id: string };
      purchase: { receipt: { itemId: string; settlement: { mode: string } }; content: string };
    };
    expect(body.merchant.id).toBe("demo-merchant");
    expect(body.reply).toContain("Glasswing demo merchant");
    expect(body.purchase.receipt.itemId).toBe("mpp-flow");
    expect(body.purchase.receipt.settlement.mode).toBe("simulated");
    expect(body.purchase.content).toContain("<svg");
  });

  it("returns a helpful reply when no merchant matches", async () => {
    const response = await fetch(`${harness.base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Unknown vendor please" }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { reply: string; merchant: unknown };
    expect(body.merchant).toBeNull();
    expect(body.reply).toContain("No merchant matched");
  });

  it("returns 503 for the fee relay when no sponsor key is configured", async () => {
    const response = await fetch(`${harness.base}/api/relay/fee-bump`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transaction: "AAAA" }),
    });
    expect(response.status).toBe(503);
  });
});
