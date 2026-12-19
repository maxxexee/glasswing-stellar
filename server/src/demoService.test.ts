import type { Server } from "node:http";

import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { buildCommitmentXdr, verifyCommitment } from "./commitment.js";
import { loadConfig } from "./config.js";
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

async function startHarness(env: Record<string, string> = {}): Promise<Harness> {
  const config = loadConfig({
    DEMO_TOKEN_INTERVAL_MS: "0",
    DEMO_BUDGET_USDC: "0.02",
    PRICE_PER_TOKEN_USDC: "0.0001",
    ...env,
  });
  const app = createApp({ config });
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
    expect(challenge.pricePerTokenUsdc).toBe("0.0001");
    expect(challenge.budgetUsdc).toBe("0.02");

    const tokens = events.filter((event): event is TokenEvent => event.type === "token");
    const receipt = events.at(-1) as ReceiptEvent;
    expect(receipt.type).toBe("receipt");
    expect(receipt.receipt.outcome).toBe("completed");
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
    expect(receiptEvent.receipt.outcome).toBe("budget_exhausted");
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
    expect(streams.body.streams[0]?.tokenIndex).toBeGreaterThan(streams.body.streams[1]?.tokenIndex ?? 0);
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
    expect(view.body.tokens).toBe(body.receipt.tokensDelivered);
    expect(view.body.committedUsdc).toBe(body.receipt.committedUsdc);
  });
});
