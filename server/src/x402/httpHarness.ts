/** Shared HTTP harness for x402 route tests. */

import type { Server } from "node:http";

import { Keypair } from "@stellar/stellar-sdk";
import { expect } from "vitest";

import { createApp } from "../app.js";
import type { ChannelSettler } from "../channelSettle.js";
import { loadConfig } from "../config.js";
import { DemoGateway } from "../demoService.js";
import { itemIntentFor, signItemIntent } from "./itemIntent.js";
import { openIntentFor, signOpenIntent } from "./protocol.js";
import {
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
} from "./types.js";

export type Harness = { server: Server; base: string; secret: string; wallet: string };
export type WalletView = {
  wallet: { address: string };
  policy: { savedLimitUsdc: string; maxAmountPerPaymentUsdc: string };
  spend: { spentInWindowUsdc: string; pendingUsdc: string; remainingUsdc: string };
  ledger: Array<{ amountUsdc: string }>;
};

const servers = new Set<Server>();

export async function closeHarnesses(): Promise<void> {
  for (const server of servers) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    servers.delete(server);
  }
}

export async function startHarness(
  env: Record<string, string> = {},
  settler?: ChannelSettler,
): Promise<Harness> {
  const secret = env.DEMO_COMMITMENT_SECRET ?? Keypair.random().secret();
  const wallet = Keypair.fromSecret(secret).publicKey();
  const config = loadConfig({
    DEMO_TOKEN_INTERVAL_MS: "0",
    DEMO_BUDGET_USDC: "0.02",
    PRICE_PER_TOKEN_USDC: "0.0001",
    DEMO_COMMITMENT_SECRET: secret,
    ...env,
  });
  const demo = settler ? new DemoGateway(config, { settler }) : undefined;
  const app = createApp({ config, demo });
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  servers.add(server);
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("server has no port");
  return { server, base: `http://127.0.0.1:${address.port}`, secret, wallet };
}

export function decodeRequired(header: string): PaymentRequired {
  return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as PaymentRequired;
}

export function decodeResponse(header: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Record<string, unknown>;
}

export async function quote(
  harness: Harness,
  presetId = "explain",
  billingMode: "token" | "second" = "token",
): Promise<PaymentRequired> {
  const modeQuery = billingMode === "second" ? "&billingMode=second" : "";
  const response = await fetch(`${harness.base}/api/x402/stream?presetId=${presetId}${modeQuery}`);
  expect(response.status).toBe(402);
  return decodeRequired(response.headers.get(PAYMENT_REQUIRED_HEADER) ?? "");
}

export function paymentHeader(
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

export async function paidStream(harness: Harness, presetId = "explain"): Promise<Response> {
  const required = await quote(harness, presetId);
  return fetch(`${harness.base}/api/x402/stream?presetId=${presetId}`, {
    headers: { [PAYMENT_SIGNATURE_HEADER]: paymentHeader(harness, required) },
  });
}

export async function quoteItem(harness: Harness, itemId = "mpp-flow"): Promise<PaymentRequired> {
  const response = await fetch(`${harness.base}/api/x402/item?itemId=${itemId}`);
  expect(response.status).toBe(402);
  return decodeRequired(response.headers.get(PAYMENT_REQUIRED_HEADER) ?? "");
}

export function itemPaymentHeader(
  harness: Harness,
  required: PaymentRequired,
  options: { secret?: string; wallet?: string; signature?: string } = {},
): string {
  const requirement = required.accepts[0];
  if (!requirement) throw new Error("quote has no accept");
  const secret = options.secret ?? harness.secret;
  const wallet = options.wallet ?? harness.wallet;
  const signature =
    options.signature ??
    signItemIntent(secret, itemIntentFor(requirement, required.resource.url));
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

export async function walletView(harness: Harness): Promise<WalletView> {
  const response = await fetch(`${harness.base}/api/x402/wallet`);
  expect(response.status).toBe(200);
  return (await response.json()) as WalletView;
}

export function fakeItemSettler() {
  const claims: Array<{ amount: bigint }> = [];
  let failOnce = false;
  const settler: ChannelSettler = {
    async claim(input) {
      if (failOnce) {
        failOnce = false;
        throw new Error("rpc unavailable");
      }
      claims.push(input);
      return { txHash: "cd".repeat(32) };
    },
    withdrawn: async () => 0n,
  };
  return {
    settler,
    claims,
    failNext: () => {
      failOnce = true;
    },
  };
}
