import type { Server } from "node:http";

import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { loadConfig } from "../config.js";
import type { ReceiptEvent, StreamEvent, TokenEvent } from "../types.js";
import { openIntentFor, signOpenIntent } from "./protocol.js";
import {
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
} from "./types.js";

type Harness = { server: Server; base: string; secret: string; wallet: string };
type WalletView = {
  wallet: { address: string };
  policy: { savedLimitUsdc: string; maxAmountPerPaymentUsdc: string };
  spend: { spentInWindowUsdc: string; pendingUsdc: string; remainingUsdc: string };
  ledger: Array<{ amountUsdc: string }>;
};

const servers = new Set<Server>();

afterEach(async () => {
  for (const server of servers) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    servers.delete(server);
  }
});

async function startHarness(env: Record<string, string> = {}): Promise<Harness> {
  const secret = env.DEMO_COMMITMENT_SECRET ?? Keypair.random().secret();
  const wallet = Keypair.fromSecret(secret).publicKey();
  const config = loadConfig({
    DEMO_TOKEN_INTERVAL_MS: "0",
    DEMO_BUDGET_USDC: "0.02",
    PRICE_PER_TOKEN_USDC: "0.0001",
    DEMO_COMMITMENT_SECRET: secret,
    ...env,
  });
  const app = createApp({ config });
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  servers.add(server);
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("server has no port");
  return { server, base: `http://127.0.0.1:${address.port}`, secret, wallet };
}

function parseEvents(body: string): StreamEvent[] {
  return body
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block.startsWith("data: "))
    .map((block) => JSON.parse(block.slice(6)) as StreamEvent);
}

function decodeRequired(header: string): PaymentRequired {
  return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as PaymentRequired;
}

function decodeResponse(header: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Record<string, unknown>;
}

async function quote(harness: Harness, presetId = "explain"): Promise<PaymentRequired> {
  const response = await fetch(`${harness.base}/api/x402/stream?presetId=${presetId}`);
  expect(response.status).toBe(402);
  return decodeRequired(response.headers.get(PAYMENT_REQUIRED_HEADER) ?? "");
}

function paymentHeader(
  harness: Harness,
  required: PaymentRequired,
  options: { secret?: string; wallet?: string; signature?: string } = {},
): string {
  const requirement = required.accepts[0];
  if (!requirement) throw new Error("quote has no accept");
  const secret = options.secret ?? harness.secret;
  const wallet = options.wallet ?? harness.wallet;
  const signature = options.signature ?? signOpenIntent(secret, openIntentFor(requirement, required.resource.url));
  const payload: PaymentPayload = {
    x402Version: X402_VERSION,
    resource: required.resource,
    accepted: requirement,
    payload: {
      type: "stellar-channel-open",
      wallet,
      nonce: String(requirement.extra.paymentId),
      signature,
    },
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

async function paidStream(harness: Harness, presetId = "explain"): Promise<Response> {
  const required = await quote(harness, presetId);
  return fetch(`${harness.base}/api/x402/stream?presetId=${presetId}`, {
    headers: { [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required) },
  });
}

async function walletView(harness: Harness): Promise<WalletView> {
  const response = await fetch(`${harness.base}/api/x402/wallet`);
  expect(response.status).toBe(200);
  return (await response.json()) as WalletView;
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
    expect(receipt.receipt.outcome).toBe("completed");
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
});
