import type { Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { DemoGateway } from "./demoService.js";

type Harness = { server: Server; base: string };

async function startHarness(): Promise<Harness> {
  const config = loadConfig({
    DEMO_TOKEN_INTERVAL_MS: "30",
    DEMO_HEARTBEAT_TIMEOUT_MS: "1500",
    DEMO_BUDGET_USDC: "0.02",
    PRICE_PER_TOKEN_USDC: "0.0001",
  });
  const app = createApp({ config, demo: new DemoGateway(config) });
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

describe("channel concurrency over HTTP", () => {
  let harness: Harness;

  beforeAll(async () => {
    harness = await startHarness();
  });

  afterAll(async () => {
    await stopHarness(harness);
  });

  it("rejects a second live stream with 409 and frees the channel after abort", async () => {
    const firstController = new AbortController();
    const first = await fetch(`${harness.base}/api/demo/stream?presetId=long&heartbeat=1`, {
      signal: firstController.signal,
    });
    expect(first.status).toBe(200);
    const firstReader = first.body?.getReader();
    if (!firstReader) throw new Error("first stream missing body");
    const firstChunk = await firstReader.read();
    expect(firstChunk.done).toBe(false);

    const second = await fetch(`${harness.base}/api/demo/stream?presetId=explain&heartbeat=1`);
    expect(second.status).toBe(409);
    const secondBody = (await second.json()) as { code: string };
    expect(secondBody.code).toBe("channel_busy");

    await firstReader.cancel().catch(() => {});
    firstController.abort();
    await new Promise((resolve) => setTimeout(resolve, 300));

    const thirdController = new AbortController();
    const third = await fetch(`${harness.base}/api/demo/stream?presetId=explain&heartbeat=1`, {
      signal: thirdController.signal,
    });
    expect(third.status).toBe(200);
    const thirdReader = third.body?.getReader();
    if (thirdReader) await thirdReader.cancel().catch(() => {});
    thirdController.abort();
  });
});
