import type { Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { DemoGateway } from "./demoService.js";
import type { SessionReceipt, StreamEvent } from "./types.js";

type Harness = { server: Server; base: string };

async function startHarness(): Promise<Harness> {
  const config = loadConfig({
    DEMO_TOKEN_INTERVAL_MS: "20",
    DEMO_HEARTBEAT_TIMEOUT_MS: "100",
    DEMO_BUDGET_USDC: "0.02",
    PRICE_PER_TOKEN_USDC: "0.0001",
  });
  const demo = new DemoGateway(config);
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

describe("walk away with heartbeat over HTTP", () => {
  let harness: Harness;

  beforeAll(async () => {
    harness = await startHarness();
  });

  afterAll(async () => {
    await stopHarness(harness);
  });

  it("stops and settles delivered tokens when heartbeats stop", async () => {
    const controller = new AbortController();
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=long&heartbeat=1`, {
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
      for (const event of parseEvents(buffer)) {
        if (event.type === "challenge") sessionId = event.sessionId;
        if (event.type === "token") sawToken = true;
      }
    }
    expect(sessionId).not.toBeNull();
    expect(sawToken).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 300));
    const settled = await fetch(`${harness.base}/api/sessions/${sessionId}`);
    const body = (await settled.json()) as { session: SessionReceipt };
    expect(body.session.phase).toBe("settled");
    expect(body.session.outcome).toBe("walked_away");
    if (body.session.billingMode !== "token") throw new Error("expected token receipt");
    expect(body.session.tokensDelivered).toBeGreaterThan(0);
    expect(body.session.tokensDelivered).toBeLessThan(200);
    expect(Number(body.session.committedUsdc)).toBeCloseTo(
      body.session.tokensDelivered * 0.0001,
      7,
    );

    await reader.cancel().catch(() => {});
    controller.abort();
  });
});
