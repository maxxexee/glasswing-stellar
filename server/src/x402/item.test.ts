import { afterEach, describe, expect, it } from "vitest";

import {
  closeHarnesses,
  decodeResponse,
  fakeItemSettler,
  itemPaymentHeader,
  quoteItem,
  startHarness,
  walletView,
} from "./httpHarness.js";
import {
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  type PaymentRequired,
} from "./types.js";

afterEach(closeHarnesses);

describe("x402 fixed price paywall item", () => {
  it("lists fixed price items and quotes one at the exact price", async () => {
    const harness = await startHarness();
    const list = await fetch(`${harness.base}/api/x402/items`);
    expect(list.status).toBe(200);
    const info = (await list.json()) as {
      items: Array<{ id: string; priceUsdc: string; mimeType: string }>;
      mode: { content: string; settlement: string };
    };
    expect(info.items.map((item) => item.id)).toEqual(["mpp-flow", "x402-headers"]);
    expect(info.items[0]?.priceUsdc).toBe("0.002");
    expect(info.mode.content).toBe("pre-made");
    expect(info.mode.settlement).toBe("simulated");

    const required = await quoteItem(harness);
    expect(required.x402Version).toBe(2);
    expect(required.resource.url).toBe("/api/x402/item?itemId=mpp-flow");
    expect(required.resource.mimeType).toBe("image/svg+xml");
    const accept = required.accepts[0];
    expect(accept?.scheme).toBe("glasswing-channel");
    expect(accept?.amount).toBe("20000");
    expect(accept?.extra.delivery).toBe("single");
    expect(accept?.extra.itemId).toBe("mpp-flow");
    expect(accept?.extra.priceUnits).toBe("20000");
    expect(typeof accept?.extra.paymentId).toBe("string");
  });

  it("settles a paid item on chain and reports the transaction in PAYMENT-RESPONSE", async () => {
    const fake = fakeItemSettler();
    const harness = await startHarness({}, fake.settler);
    const first = await quoteItem(harness);
    const response = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: itemPaymentHeader(harness, first) },
    });
    expect(response.status).toBe(200);
    const result = decodeResponse(response.headers.get(PAYMENT_RESPONSE_HEADER) ?? "");
    expect(result.success).toBe(true);
    expect(result.settlementMode).toBe("onchain");
    expect(result.transaction).toBe("cd".repeat(32));
    expect(fake.claims[0]?.amount).toBe(20000n);

    const second = await quoteItem(harness, "x402-headers");
    const next = await fetch(`${harness.base}/api/x402/item?itemId=x402-headers`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: itemPaymentHeader(harness, second) },
    });
    expect(next.status).toBe(200);
    expect(fake.claims[1]?.amount).toBe(40000n);

    const items = await fetch(`${harness.base}/api/x402/items`);
    const info = (await items.json()) as { mode: { settlement: string } };
    expect(info.mode.settlement).toBe("onchain");
  });

  it("returns 502 and keeps the wallet untouched when the item claim fails", async () => {
    const fake = fakeItemSettler();
    fake.failNext();
    const harness = await startHarness({}, fake.settler);
    const required = await quoteItem(harness);
    const response = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: itemPaymentHeader(harness, required) },
    });
    expect(response.status).toBe(502);
    expect(((await response.json()) as { code: string }).code).toBe("settlement_failed");
    const wallet = await walletView(harness);
    expect(wallet.spend.spentInWindowUsdc).toBe("0");
    expect(wallet.spend.pendingUsdc).toBe("0");
    expect(wallet.ledger).toHaveLength(0);

    const retry = await quoteItem(harness);
    const second = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: itemPaymentHeader(harness, retry) },
    });
    expect(second.status).toBe(200);
  });

  it("delivers the item with a valid signed proof and one wallet debit", async () => {
    const harness = await startHarness();
    const required = await quoteItem(harness);
    const response = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: itemPaymentHeader(harness, required) },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/svg+xml");
    const svg = await response.text();
    expect(svg).toContain("<svg");
    expect(svg).toContain("MPP payment flow on Stellar");
    const result = decodeResponse(response.headers.get(PAYMENT_RESPONSE_HEADER) ?? "");
    expect(result.success).toBe(true);
    expect(result.payer).toBe(harness.wallet);
    expect(result.network).toBe("stellar:testnet");
    expect(result.settlementMode).toBe("simulated");

    const wallet = await walletView(harness);
    expect(wallet.spend.pendingUsdc).toBe("0");
    expect(wallet.spend.spentInWindowUsdc).toBe("0.002");
    expect(wallet.ledger).toHaveLength(1);
    expect(wallet.ledger[0]?.amountUsdc).toBe("0.002");
  });

  it("rejects a replay, a tampered proof, and an unknown item", async () => {
    const harness = await startHarness();
    const required = await quoteItem(harness);
    const header = itemPaymentHeader(harness, required);
    const first = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: header },
    });
    expect(first.status).toBe(200);
    const replay = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: header },
    });
    expect(replay.status).toBe(400);
    expect(((await replay.json()) as { code: string }).code).toBe("challenge_invalid");

    const fresh = await quoteItem(harness);
    const tampered = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: {
        [PAYMENT_SIGNATURE_HEADER]: itemPaymentHeader(harness, fresh, {
          signature: "00".repeat(64),
        }),
      },
    });
    expect(tampered.status).toBe(400);
    expect(((await tampered.json()) as { code: string }).code).toBe("payment_proof_invalid");
    const failure = decodeResponse(tampered.headers.get(PAYMENT_RESPONSE_HEADER) ?? "");
    expect(failure.success).toBe(false);
    expect(failure.errorReason).toBe("payment_proof_invalid");
    expect((await walletView(harness)).ledger).toHaveLength(1);

    const unknown = await fetch(`${harness.base}/api/x402/item?itemId=nope`);
    expect(unknown.status).toBe(400);
    expect(((await unknown.json()) as { code: string }).code).toBe("invalid_item");
  });

  it("applies the saved wallet cap to a demo paywall purchase", async () => {
    const harness = await startHarness({ X402_MAX_CUMULATIVE_USDC: "0.001" });
    const response = await fetch(`${harness.base}/api/demo/item`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: "x402-headers" }),
    });
    expect(response.status).toBe(402);
    expect(((await response.json()) as { code: string }).code).toBe("cumulative_cap");
    const wallet = await walletView(harness);
    expect(wallet.spend.spentInWindowUsdc).toBe("0");
    expect(wallet.ledger).toHaveLength(0);
  });

  it("delivers an item on the trusted demo path and records channel activity", async () => {
    const harness = await startHarness();
    const response = await fetch(`${harness.base}/api/demo/item`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: "x402-headers" }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      purchase: {
        item: { id: string };
        receipt: {
          itemId: string;
          priceUsdc: string;
          walletAddress: string;
          settlement: { mode: string };
          commitment: { amountUnits: string; signature: string };
        };
        content: string;
      };
    };
    expect(body.purchase.item.id).toBe("x402-headers");
    expect(body.purchase.receipt.itemId).toBe("x402-headers");
    expect(body.purchase.receipt.priceUsdc).toBe("0.002");
    expect(body.purchase.receipt.walletAddress).toBe(harness.wallet);
    expect(body.purchase.receipt.settlement.mode).toBe("simulated");
    expect(body.purchase.receipt.commitment.amountUnits).toBe("20000");
    expect((JSON.parse(body.purchase.content) as { x402Version: number }).x402Version).toBe(2);

    const wallet = await walletView(harness);
    expect(wallet.spend.spentInWindowUsdc).toBe("0.002");
    expect(wallet.ledger).toHaveLength(1);
    expect(wallet.ledger[0]?.amountUsdc).toBe("0.002");

    const channels = await fetch(`${harness.base}/api/channels`);
    const channelList = (await channels.json()) as { channels: Array<{ address: string }> };
    const address = channelList.channels[0]?.address ?? "";
    const streams = await fetch(`${harness.base}/api/channels/${address}/streams?limit=5`);
    const rows = (await streams.json()) as {
      streams: Array<{ billingMode: string; itemId?: string; cumulativeUsdc: string }>;
    };
    const row = rows.streams.find((entry) => entry.billingMode === "item");
    expect(row?.itemId).toBe("x402-headers");
    expect(row?.cumulativeUsdc).toBe("0.002");
  });

  it("completes the dashboard flow through 402, quote-bound demo signing, and signed retry", async () => {
    const harness = await startHarness();
    const path = "/api/x402/item?itemId=mpp-flow";
    const quoteResponse = await fetch(`${harness.base}${path}`);
    expect(quoteResponse.status).toBe(402);
    const required = decodeResponse(
      quoteResponse.headers.get(PAYMENT_REQUIRED_HEADER) ?? "",
    ) as unknown as PaymentRequired;
    const paymentId = required.accepts[0]?.extra.paymentId;
    expect(typeof paymentId).toBe("string");

    const proofResponse = await fetch(`${harness.base}/api/demo/item-proof`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: "mpp-flow", paymentId }),
    });
    expect(proofResponse.status).toBe(200);
    const proof = (await proofResponse.json()) as { paymentSignature: string };

    const paidResponse = await fetch(`${harness.base}${path}`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: proof.paymentSignature },
    });
    expect(paidResponse.status).toBe(200);
    expect(paidResponse.headers.get("content-type")).toContain("image/svg+xml");
    const settlement = decodeResponse(paidResponse.headers.get(PAYMENT_RESPONSE_HEADER) ?? "");
    const receipt = settlement.receipt as {
      id: string;
      itemId: string;
      settlement: { mode: string };
      commitment: { amountUnits: string };
    };
    expect(settlement.success).toBe(true);
    expect(receipt.id).toBe(paymentId);
    expect(receipt.itemId).toBe("mpp-flow");
    expect(receipt.settlement.mode).toBe("simulated");
    expect(receipt.commitment.amountUnits).toBe("20000");
    expect(await paidResponse.text()).toContain("<svg");

    const wallet = await walletView(harness);
    expect(wallet.spend.spentInWindowUsdc).toBe("0.002");
    expect(wallet.ledger).toHaveLength(1);
  });

  it("refuses a demo proof request without a matching open item quote", async () => {
    const harness = await startHarness();
    const response = await fetch(`${harness.base}/api/demo/item-proof`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: "mpp-flow", paymentId: "unknown" }),
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { code: string }).code).toBe("challenge_invalid");
    expect((await walletView(harness)).ledger).toHaveLength(0);
  });

  it("exposes x402 headers to allowed browser origins", async () => {
    const harness = await startHarness();
    const response = await fetch(`${harness.base}/api/x402/item?itemId=mpp-flow`, {
      headers: { Origin: "https://glasswing.run" },
    });
    expect(response.status).toBe(402);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://glasswing.run");
    expect(response.headers.get("access-control-expose-headers")).toBe(
      "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
    );
  });
});
