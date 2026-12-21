import http from "node:http";

import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";

import type { ReceiptEvent, StreamEvent, TokenEvent } from "../types.js";
import {
  closeHarnesses,
  decodeResponse,
  fakeItemSettler,
  paidStream,
  paymentHeader,
  quote,
  startHarness,
  walletView,
} from "./httpHarness.js";
import {
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
} from "./types.js";

afterEach(closeHarnesses);

type RawResponse = { status: number; body: string; trailers: Record<string, string | undefined> };

function rawGet(url: string, headers: Record<string, string>): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { headers }, (response) => {
      let body = "";
      response.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8");
      });
      response.on("end", () => {
        resolve({ status: response.statusCode ?? 0, body, trailers: response.trailers });
      });
    });
    request.on("error", reject);
  });
}

function parseEvents(body: string): StreamEvent[] {
  return body
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block.startsWith("data: "))
    .map((block) => JSON.parse(block.slice(6)) as StreamEvent);
}

describe("x402 quote and paid stream", () => {
  it("returns an x402 v2 402 quote with Stellar network, asset, and channel terms", async () => {
    const harness = await startHarness();
    const required = await quote(harness);
    expect(required.x402Version).toBe(2);
    expect(required.error).toContain("PAYMENT-SIGNATURE");
    expect(required.resource.url).toBe("/api/x402/stream?presetId=explain");
    const accept = required.accepts[0];
    expect(accept?.scheme).toBe("glasswing-channel");
    expect(accept?.network).toBe("stellar:testnet");
    expect(accept?.asset).toBe("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
    expect(accept?.amount).toBe("200000");
    expect(accept?.maxTimeoutSeconds).toBe(300);
    expect(accept?.extra.settlementModel).toBe("batch-settlement");
    expect(accept?.extra.pricePerTokenUnits).toBe("1000");
    expect(typeof accept?.extra.paymentId).toBe("string");
  });

  it("streams with a valid signed payment payload and records one wallet debit", async () => {
    const harness = await startHarness();
    const response = await paidStream(harness);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const events = parseEvents(await response.text());
    const receipt = events.at(-1) as ReceiptEvent;
    expect(receipt.type).toBe("receipt");
    expect(receipt.receipt.billingMode).toBe("token");
    expect(receipt.receipt.outcome).toBe("completed");
    if (receipt.receipt.billingMode !== "token") throw new Error("expected token receipt");
    const tokens = events.filter((event): event is TokenEvent => event.type === "token");
    expect(receipt.receipt.tokensDelivered).toBe(tokens.length);
    expect(receipt.receipt.settlement.mode).toBe("simulated");

    const wallet = await walletView(harness);
    expect(wallet.wallet.address).toBe(harness.wallet);
    expect(wallet.policy.savedLimitUsdc).toBe("1");
    expect(wallet.policy.maxAmountPerPaymentUsdc).toBe("0.02");
    expect(wallet.spend.pendingUsdc).toBe("0");
    expect(wallet.spend.spentInWindowUsdc).toBe(receipt.receipt.committedUsdc);
    expect(wallet.ledger).toHaveLength(1);
    expect(wallet.ledger[0]?.amountUsdc).toBe(receipt.receipt.committedUsdc);
  });

  it("rejects a tampered payment proof with 400 and a failure header", async () => {
    const harness = await startHarness();
    const required = await quote(harness);
    const response = await fetch(`${harness.base}/api/x402/stream?presetId=explain`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required, { signature: "00".repeat(64) }) },
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("payment_proof_invalid");
    const failure = decodeResponse(response.headers.get(PAYMENT_RESPONSE_HEADER) ?? "");
    expect(failure.success).toBe(false);
    expect(failure.errorReason).toBe("payment_proof_invalid");
    expect((await walletView(harness)).spend.spentInWindowUsdc).toBe("0");
  });

  it("refuses a valid signature from a wallet with no saved spending limit", async () => {
    const harness = await startHarness();
    const required = await quote(harness);
    const stranger = Keypair.random();
    const response = await fetch(`${harness.base}/api/x402/stream?presetId=explain`, {
      headers: {
        [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required, {
          secret: stranger.secret(),
          wallet: stranger.publicKey(),
        }),
      },
    });
    expect(response.status).toBe(402);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("wallet_not_configured");
    const failure = decodeResponse(response.headers.get(PAYMENT_RESPONSE_HEADER) ?? "");
    expect(failure.errorReason).toBe("wallet_not_configured");
    expect(failure.payer).toBe(stranger.publicKey());
  });

  it("rejects a second session at the rolling cumulative cap", async () => {
    const harness = await startHarness({ X402_MAX_CUMULATIVE_USDC: "0.0205" });
    const first = await paidStream(harness);
    expect(first.status).toBe(200);
    const events = parseEvents(await first.text());
    const receipt = events.at(-1) as ReceiptEvent;
    const afterFirst = await walletView(harness);
    expect(afterFirst.spend.spentInWindowUsdc).toBe(receipt.receipt.committedUsdc);
    expect(Number(receipt.receipt.committedUsdc)).toBeLessThan(0.0205);

    const required = await quote(harness, "explain");
    const second = await fetch(`${harness.base}/api/x402/stream?presetId=explain`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required) },
    });
    expect(second.status).toBe(402);
    const body = (await second.json()) as { code: string };
    expect(body.code).toBe("cumulative_cap");
    const failure = decodeResponse(second.headers.get(PAYMENT_RESPONSE_HEADER) ?? "");
    expect(failure.success).toBe(false);
    expect(failure.errorReason).toBe("cumulative_cap");
    expect((await walletView(harness)).spend.pendingUsdc).toBe("0");
  });

  it("applies the same wallet limits to the demo stream path", async () => {
    const harness = await startHarness({ X402_MAX_CUMULATIVE_USDC: "0.003" });
    const blocked = await fetch(`${harness.base}/api/demo/stream?presetId=explain`);
    const blockedBody = (await blocked.json()) as { code: string };
    expect(blocked.status).toBe(402);
    expect(blockedBody.code).toBe("cumulative_cap");
    expect((await walletView(harness)).spend.spentInWindowUsdc).toBe("0");
  });

  it("charges only delivered tokens when the paid client aborts", async () => {
    const harness = await startHarness({ DEMO_TOKEN_INTERVAL_MS: "10" });
    const required = await quote(harness, "long");
    const controller = new AbortController();
    const response = await fetch(`${harness.base}/api/x402/stream?presetId=long`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required) },
      signal: controller.signal,
    });
    const reader = response.body?.getReader();
    if (!reader) throw new Error("stream body missing");
    const decoder = new TextDecoder();
    let buffer = "";
    let sawToken = false;
    while (!sawToken) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      if (buffer.includes('"type":"token"')) sawToken = true;
    }
    expect(sawToken).toBe(true);
    const pending = await walletView(harness);
    expect(pending.spend.pendingUsdc).toBe("0.02");
    await reader.cancel();
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 80));

    const settled = await walletView(harness);
    expect(settled.spend.pendingUsdc).toBe("0");
    expect(Number(settled.spend.spentInWindowUsdc)).toBeGreaterThan(0);
    expect(Number(settled.spend.spentInWindowUsdc)).toBeLessThan(0.02);
    expect(settled.ledger).toHaveLength(1);
    const challenge = parseEvents(buffer).find((event) => event.type === "challenge");
    expect(challenge?.type).toBe("challenge");
    const sessionId = challenge?.sessionId ?? "";
    expect(sessionId).toBeTruthy();
    const session = await fetch(`${harness.base}/api/sessions/${sessionId}`);
    const sessionBody = (await session.json()) as { session: { phase: string; outcome: string } };
    expect(sessionBody.session.phase).toBe("settled");
    expect(sessionBody.session.outcome).toBe("walked_away");
  });

  it("quotes and streams a per-second session with one wallet debit", async () => {
    const harness = await startHarness({ DEMO_SECOND_INTERVAL_MS: "0" });
    const required = await quote(harness, "long", "second");
    expect(required.resource.url).toBe("/api/x402/stream?presetId=long&billingMode=second");
    const accept = required.accepts[0];
    expect(accept?.extra.billingMode).toBe("second");
    expect(accept?.extra.pricePerSecondUnits).toBe("40000");
    expect(accept?.extra.pricePerSecondUsdc).toBe("0.004");
    expect(accept?.extra.maxSeconds).toBe(5);
    expect(accept?.extra.totalSeconds).toBe(19);
    const response = await fetch(`${harness.base}/api/x402/stream?presetId=long&billingMode=second`, {
      headers: { [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required) },
    });
    expect(response.status).toBe(200);
    const events = parseEvents(await response.text());
    const ticks = events.filter((event) => event.type === "tick");
    expect(ticks).toHaveLength(5);
    const receipt = events.at(-1) as ReceiptEvent;
    expect(receipt.receipt.billingMode).toBe("second");
    expect(receipt.receipt.outcome).toBe("budget_exhausted");
    if (receipt.receipt.billingMode !== "second") throw new Error("expected second receipt");
    expect(receipt.receipt.secondsDelivered).toBe(5);
    expect(receipt.receipt.committedUsdc).toBe("0.02");

    const wallet = await walletView(harness);
    expect(wallet.spend.pendingUsdc).toBe("0");
    expect(wallet.spend.spentInWindowUsdc).toBe("0.02");
    expect(wallet.ledger).toHaveLength(1);
    expect(wallet.ledger[0]?.amountUsdc).toBe("0.02");
  });

  it("sends the close settlement in a PAYMENT-RESPONSE trailer on the paid stream", async () => {
    const fake = fakeItemSettler();
    const harness = await startHarness({ DEMO_SECOND_INTERVAL_MS: "0" }, fake.settler);
    const required = await quote(harness);
    const response = await rawGet(`${harness.base}/api/x402/stream?presetId=explain`, {
      [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required),
    });
    expect(response.status).toBe(200);
    expect(response.body).toContain('"type":"receipt"');
    const result = decodeResponse(response.trailers["payment-response"] ?? "");
    expect(result.success).toBe(true);
    expect(result.payer).toBe(harness.wallet);
    expect(result.settlementMode).toBe("onchain");
    expect(result.transaction).toBe("cd".repeat(32));
  });
});
