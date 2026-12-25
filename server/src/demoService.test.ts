import type { Server } from "node:http";

import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import type { ChannelSettler } from "./channelSettle.js";
import { buildCommitmentXdr, verifyCommitment } from "./commitment.js";
import { loadConfig } from "./config.js";
import { ChannelBusyError, DemoGateway } from "./demoService.js";
import type {
  ChallengeEvent,
  ChannelSummary,
  ChannelView,
  DemoInfo,
  ReceiptEvent,
  SessionReceipt,
  SessionView,
  StreamEvent,
  StreamRow,
  TokenEvent,
} from "./types.js";

type Harness = { server: Server; base: string };
type Json = Record<string, unknown>;

async function startHarness(
  env: Record<string, string> = {},
  settler?: ChannelSettler,
): Promise<Harness> {
  const config = loadConfig({
    DEMO_TOKEN_INTERVAL_MS: "0",
    DEMO_SECOND_INTERVAL_MS: "0",
    DEMO_BUDGET_USDC: "0.02",
    PRICE_PER_TOKEN_USDC: "0.0001",
    ...env,
  });
  const demo = new DemoGateway(config, settler ? { settler } : {});
  const app = createApp({ config, demo });
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("server has no port");
  return { server, base: `http://127.0.0.1:${address.port}` };
}

async function stopHarness(harness: Harness): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    harness.server.close((error) => (error ? reject(error) : resolve()));
  });
}

function parseEvents(body: string): StreamEvent[] {
  return body
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block.startsWith("data: "))
    .map((block) => JSON.parse(block.slice("data: ".length)) as StreamEvent);
}

async function getJson<T>(url: string): Promise<{ status: number; body: T }> {
  const response = await fetch(url);
  return { status: response.status, body: (await response.json()) as T };
}

describe("demo gateway over HTTP", () => {
  let harness: Harness;

  beforeAll(async () => {
    harness = await startHarness();
  });

  afterAll(async () => {
    await stopHarness(harness);
  });

  it("serves health and one demo channel", async () => {
    const health = await getJson<Json>(`${harness.base}/api/health`);
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);
    expect(health.body.channelCount).toBe(1);

    const list = await getJson<{ channels: ChannelSummary[] }>(`${harness.base}/api/channels`);
    expect(list.body.channels).toHaveLength(1);
    const channel = list.body.channels[0];
    expect(channel?.address).toMatch(/^C[A-Z2-7]{55}$/);
    expect(channel?.label).toBe("Demo inference channel");

    const view = await getJson<ChannelView>(`${harness.base}/api/channels/${channel?.address}`);
    expect(view.body.budgetUsdc).toBe("0.02");
    expect(view.body.committedUsdc).toBe("0");
    expect(view.body.policy.commitmentKey).toMatch(/^G[A-Z2-7]{55}$/);
    expect(view.body.explorerUrl).toBeNull();

    const missing = await getJson<Json>(`${harness.base}/api/channels/CUNKNOWN`);
    expect(missing.status).toBe(404);
  });

  it("describes presets and marks the demo mode honestly", async () => {
    const info = await getJson<DemoInfo>(`${harness.base}/api/demo`);
    expect(info.status).toBe(200);
    expect(info.body.mode.tokens).toBe("scripted");
    expect(info.body.mode.settlement).toBe("simulated");
    expect(info.body.prompt.enabled).toBe(false);
    expect(info.body.proof.channelExplorerUrl).toBeNull();
    expect(info.body.presets.map((preset) => preset.id)).toContain("long");
    const long = info.body.presets.find((preset) => preset.id === "long");
    expect(long?.tokens ?? 0).toBeGreaterThan(200);
  });

  it("streams a short answer with verifiable commitments and a receipt", async () => {
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=explain`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const events = parseEvents(await response.text());

    const challenge = events[0] as ChallengeEvent;
    expect(challenge.type).toBe("challenge");
    expect(challenge.protocol).toBe("mpp");
    expect(challenge.billingMode).toBe("token");
    if (challenge.billingMode !== "token") throw new Error("expected token challenge");
    expect(challenge.pricePerTokenUsdc).toBe("0.0001");
    expect(challenge.budgetUsdc).toBe("0.02");

    const tokens = events.filter((event): event is TokenEvent => event.type === "token");
    const receipt = events.at(-1) as ReceiptEvent;
    expect(receipt.type).toBe("receipt");
    expect(receipt.receipt.billingMode).toBe("token");
    expect(receipt.receipt.outcome).toBe("completed");
    if (receipt.receipt.billingMode !== "token") throw new Error("expected token receipt");
    expect(receipt.receipt.tokensDelivered).toBe(tokens.length);
    expect(tokens.map((event) => event.text).join("")).toContain("MPP is a payment protocol");

    const payload = buildCommitmentXdr({
      channel: challenge.channelAddress,
      amount: BigInt(receipt.receipt.latestCommitment.amountUnits),
      network: "testnet",
    });
    expect(verifyCommitment(challenge.commitmentKey, payload, receipt.receipt.latestCommitment.signature)).toBe(true);

    const session = await getJson<{ session: SessionView }>(`${harness.base}/api/sessions/${receipt.receipt.id}`);
    expect(session.body.session.phase).toBe("settled");
    expect(session.body.session.settlement?.mode).toBe("simulated");

    const settledResponse = await fetch(
      `${harness.base}/api/sessions/${receipt.receipt.id}/settle`,
      { method: "POST" },
    );
    expect(settledResponse.status).toBe(200);
    const settled = (await settledResponse.json()) as { receipt: SessionReceipt };
    expect(settled.receipt.committedUsdc).toBe(receipt.receipt.committedUsdc);
    expect(settled.receipt.phase).toBe("settled");
  });

  it("stops the long answer at the session budget", async () => {
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=long`);
    const events = parseEvents(await response.text());
    const receiptEvent = events.at(-1) as ReceiptEvent;
    const tokens = events.filter((event): event is TokenEvent => event.type === "token");

    expect(tokens).toHaveLength(200);
    expect(receiptEvent.receipt.billingMode).toBe("token");
    expect(receiptEvent.receipt.outcome).toBe("budget_exhausted");
    if (receiptEvent.receipt.billingMode !== "token") throw new Error("expected token receipt");
    expect(receiptEvent.receipt.tokensDelivered).toBe(200);
    expect(receiptEvent.receipt.committedUsdc).toBe("0.02");
    expect(receiptEvent.receipt.leftUsdc).toBe("0");
    expect(tokens.at(-1)?.leftUsdc).toBe("0");
  });

  it("rejects an unknown preset with a JSON error", async () => {
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=nope`);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("invalid_preset");
  });

  it("lists stream rows newest first after a session", async () => {
    const list = await getJson<{ channels: ChannelSummary[] }>(`${harness.base}/api/channels`);
    const address = list.body.channels[0]?.address ?? "";
    const streams = await getJson<{ streams: StreamRow[] }>(
      `${harness.base}/api/channels/${address}/streams?limit=5`,
    );
    expect(streams.body.streams).toHaveLength(5);
    expect(streams.body.streams[0]?.unitIndex).toBeGreaterThan(streams.body.streams[1]?.unitIndex ?? 0);
    expect(streams.body.streams[0]?.billingMode).toBe("token");
  });
});

describe("walk away over HTTP", () => {
  let harness: Harness;
  let channelAddress: string;

  beforeAll(async () => {
    harness = await startHarness({ DEMO_TOKEN_INTERVAL_MS: "10" });
    const list = await getJson<{ channels: ChannelSummary[] }>(`${harness.base}/api/channels`);
    channelAddress = list.body.channels[0]?.address ?? "";
  });

  afterAll(async () => {
    await stopHarness(harness);
  });

  it("stops on client abort and settles only delivered tokens", async () => {
    const controller = new AbortController();
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=long`, {
      signal: controller.signal,
    });
    const reader = response.body?.getReader();
    if (!reader) throw new Error("stream body missing");
    const decoder = new TextDecoder();
    let buffer = "";
    let sessionId: string | null = null;
    let sawToken = false;
    while (!sawToken) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      for (const block of buffer.split("\n\n")) {
        if (!block.startsWith("data: ")) continue;
        const event = JSON.parse(block.slice(6)) as StreamEvent;
        if (event.type === "challenge") sessionId = event.sessionId;
        if (event.type === "token") sawToken = true;
      }
    }
    expect(sessionId).not.toBeNull();
    expect(sawToken).toBe(true);
    await reader.cancel();
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 80));

    const settled = await fetch(`${harness.base}/api/sessions/${sessionId}/settle`, { method: "POST" });
    const body = (await settled.json()) as { receipt: SessionReceipt };
    expect(body.receipt.outcome).toBe("walked_away");
    expect(body.receipt.phase).toBe("settled");
    if (body.receipt.billingMode !== "token") throw new Error("expected token receipt");
    expect(body.receipt.tokensDelivered).toBeGreaterThan(0);
    expect(body.receipt.tokensDelivered).toBeLessThan(460);
    expect(Number(body.receipt.committedUsdc)).toBeCloseTo(body.receipt.tokensDelivered * 0.0001, 7);

    const payload = buildCommitmentXdr({
      channel: channelAddress,
      amount: BigInt(body.receipt.latestCommitment.amountUnits),
      network: "testnet",
    });
    const wrongKey = Keypair.random().publicKey();
    expect(verifyCommitment(wrongKey, payload, body.receipt.latestCommitment.signature)).toBe(false);

    const view = await getJson<ChannelView>(`${harness.base}/api/channels/${channelAddress}`);
    expect(view.body.billingMode).toBe("token");
    expect(view.body.units).toBe(body.receipt.tokensDelivered);
    expect(view.body.committedUsdc).toBe(body.receipt.committedUsdc);
  });
});

describe("per-second stream over HTTP", () => {
  let harness: Harness;

  beforeAll(async () => {
    harness = await startHarness({ DEMO_SECOND_INTERVAL_MS: "0" });
  });

  afterAll(async () => {
    await stopHarness(harness);
  });

  it("streams one chunk per second and prices each second", async () => {
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=explain&billingMode=second`);
    expect(response.status).toBe(200);
    const events = parseEvents(await response.text());
    const challenge = events[0] as ChallengeEvent;
    expect(challenge.billingMode).toBe("second");
    if (challenge.billingMode !== "second") throw new Error("expected second challenge");
    expect(challenge.pricePerSecondUsdc).toBe("0.004");
    expect(challenge.pricePerSecondUnits).toBe("40000");
    expect(challenge.totalSeconds).toBe(4);
    expect(challenge.maxSeconds).toBe(4);
    expect(challenge.tokensPerSecond).toBe(25);

    const ticks = events.filter((event) => event.type === "tick");
    expect(ticks).toHaveLength(4);
    const receipt = events.at(-1) as ReceiptEvent;
    expect(receipt.receipt.billingMode).toBe("second");
    expect(receipt.receipt.outcome).toBe("completed");
    if (receipt.receipt.billingMode !== "second") throw new Error("expected second receipt");
    expect(receipt.receipt.secondsDelivered).toBe(4);
    expect(receipt.receipt.committedUsdc).toBe("0.016");
    expect(receipt.receipt.leftUsdc).toBe("0.004");
    expect(ticks.map((event) => (event.type === "tick" ? event.text : "")).join("")).toContain(
      "MPP is a payment protocol",
    );

    const payload = buildCommitmentXdr({
      channel: challenge.channelAddress,
      amount: BigInt(receipt.receipt.latestCommitment.amountUnits),
      network: "testnet",
    });
    expect(verifyCommitment(challenge.commitmentKey, payload, receipt.receipt.latestCommitment.signature)).toBe(true);

    const channel = await getJson<{ channels: ChannelSummary[] }>(`${harness.base}/api/channels`);
    const view = await getJson<ChannelView>(
      `${harness.base}/api/channels/${channel.body.channels[0]?.address}`,
    );
    expect(view.body.billingMode).toBe("second");
    expect(view.body.units).toBe(4);
    expect(view.body.policy.pricePerSecondUsdc).toBe("0.004");
  });

  it("stops the long answer at the five second budget cap", async () => {
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=long&billingMode=second`);
    const events = parseEvents(await response.text());
    const ticks = events.filter((event) => event.type === "tick");
    const receipt = events.at(-1) as ReceiptEvent;
    expect(ticks).toHaveLength(5);
    expect(receipt.receipt.billingMode).toBe("second");
    expect(receipt.receipt.outcome).toBe("budget_exhausted");
    if (receipt.receipt.billingMode !== "second") throw new Error("expected second receipt");
    expect(receipt.receipt.secondsDelivered).toBe(5);
    expect(receipt.receipt.committedUsdc).toBe("0.02");
    expect(receipt.receipt.leftUsdc).toBe("0");
  });

  it("rejects an unknown billing mode with a JSON error", async () => {
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=explain&billingMode=minute`);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("invalid_billing_mode");
  });
});

type Claim = { channel: string; amount: bigint; signature: string };

function fakeSettler(withdrawn = 0n) {
  const claims: Claim[] = [];
  let failOnce = false;
  const settler: ChannelSettler = {
    async claim(input) {
      if (failOnce) {
        failOnce = false;
        throw new Error("rpc unavailable");
      }
      claims.push(input);
      return { txHash: "ab".repeat(32) };
    },
    withdrawn: async () => withdrawn,
  };
  return { settler, claims, failNext: () => { failOnce = true; } };
}

describe("on-chain settlement over HTTP", () => {
  it("claims the latest cumulative commitment and returns the tx hash", async () => {
    const fake = fakeSettler();
    const harness = await startHarness({}, fake.settler);
    try {
      const events = parseEvents(await (await fetch(`${harness.base}/api/demo/stream?presetId=explain`)).text());
      const first = (events.at(-1) as ReceiptEvent).receipt;
      expect(first.settlement.mode).toBe("onchain");
      expect(first.settlement.txHash).toBe("ab".repeat(32));
      expect(first.settlement.note).toContain("Settled on chain");
      expect(fake.claims).toHaveLength(1);
      expect(fake.claims[0]?.channel).toBe(first.channelAddress);
      expect(fake.claims[0]?.amount).toBe(BigInt(first.latestCommitment.amountUnits));
      expect(fake.claims[0]?.signature).toBe(first.latestCommitment.signature);

      const repeat = await fetch(`${harness.base}/api/sessions/${first.id}/settle`, { method: "POST" });
      const repeatBody = (await repeat.json()) as { receipt: SessionReceipt };
      expect(repeatBody.receipt.settlement.txHash).toBe("ab".repeat(32));
      expect(fake.claims).toHaveLength(1);

      const more = parseEvents(await (await fetch(`${harness.base}/api/demo/stream?presetId=pricing`)).text());
      const second = (more.at(-1) as ReceiptEvent).receipt;
      if (second.billingMode !== "token") throw new Error("expected token receipt");
      const expected = (fake.claims[0]?.amount ?? 0n) + BigInt(second.tokensDelivered) * 1000n;
      expect(BigInt(second.latestCommitment.amountUnits)).toBe(expected);
      expect(fake.claims[1]?.amount).toBe(expected);

      const info = await getJson<DemoInfo>(`${harness.base}/api/demo`);
      expect(info.body.mode.settlement).toBe("onchain");
      expect(info.body.proof.channelExplorerUrl).toContain(first.channelAddress);
      expect(info.body.proof.latestSettlement?.txHash).toBe("ab".repeat(32));
      expect(info.body.proof.latestSettlement?.kind).toBe("stream");
    } finally {
      await stopHarness(harness);
    }
  });

  it("can retry a failed claim and still settles the session once", async () => {
    const fake = fakeSettler();
    fake.failNext();
    const harness = await startHarness({}, fake.settler);
    try {
      const events = parseEvents(await (await fetch(`${harness.base}/api/demo/stream?presetId=pricing`)).text());
      const challenge = events[0] as ChallengeEvent;
      expect(events.at(-1)?.type).not.toBe("receipt");

      const retry = await fetch(`${harness.base}/api/sessions/${challenge.sessionId}/settle`, {
        method: "POST",
      });
      expect(retry.status).toBe(200);
      const body = (await retry.json()) as { receipt: SessionReceipt };
      expect(body.receipt.settlement.mode).toBe("onchain");
      expect(body.receipt.settlement.txHash).toBe("ab".repeat(32));
      expect(fake.claims).toHaveLength(1);
    } finally {
      await stopHarness(harness);
    }
  });

  it("rejects a second live session on the same channel", async () => {
    const fake = fakeSettler();
    const config = loadConfig({
      DEMO_TOKEN_INTERVAL_MS: "0",
      DEMO_BUDGET_USDC: "0.02",
      PRICE_PER_TOKEN_USDC: "0.0001",
    });
    const demo = new DemoGateway(config, { settler: fake.settler });
    const first = await demo.startSession("explain");
    if (!first) throw new Error("expected a session");
    await expect(demo.startSession("explain")).rejects.toThrow(ChannelBusyError);
    const receipt = await demo.settle(first.sessionId);
    expect(receipt?.receipt.settlement.mode).toBe("onchain");
    expect(await demo.startSession("explain")).not.toBeNull();
  });

  it("continues cumulative claims from the on-chain withdrawn total after a restart", async () => {
    const fake = fakeSettler(500000n);
    const config = loadConfig({
      DEMO_TOKEN_INTERVAL_MS: "0",
      DEMO_BUDGET_USDC: "0.02",
      PRICE_PER_TOKEN_USDC: "0.0001",
    });
    const demo = new DemoGateway(config, { settler: fake.settler });
    const challenge = await demo.startSession("explain");
    if (!challenge) throw new Error("expected a session");
    expect(challenge.initialCommitment.amountUnits).toBe("500000");
    await demo.nextChunk(challenge.sessionId);
    const receipt = await demo.settle(challenge.sessionId);
    expect(fake.claims[0]?.amount).toBe(501000n);
    expect(receipt?.receipt.committedUsdc).toBe("0.0001");
    expect(receipt?.receipt.latestCommitment.amountUnits).toBe("501000");
  });

  it("settles item purchases cumulatively and blocks them while a stream is live", async () => {
    const fake = fakeSettler();
    const config = loadConfig({
      DEMO_TOKEN_INTERVAL_MS: "0",
      DEMO_BUDGET_USDC: "0.02",
      PRICE_PER_TOKEN_USDC: "0.0001",
    });
    const demo = new DemoGateway(config, { settler: fake.settler });
    const challenge = await demo.startSession("explain");
    if (!challenge) throw new Error("expected a session");
    const item = { paymentId: "item-1", itemId: "x402-headers", priceUnits: 20000n };
    await expect(demo.settleItem(item)).rejects.toThrow(ChannelBusyError);
    await demo.nextChunk(challenge.sessionId);
    await demo.settle(challenge.sessionId);
    const streamed = fake.claims[0]?.amount ?? 0n;

    const sale = await demo.settleItem(item);
    expect(sale.settlement.mode).toBe("onchain");
    expect(sale.settlement.txHash).toBe("ab".repeat(32));
    expect(fake.claims[1]?.amount).toBe(streamed + 20000n);
    expect(sale.commitment.amountUnits).toBe((streamed + 20000n).toString());
  });
});
