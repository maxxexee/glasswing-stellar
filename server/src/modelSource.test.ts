import type { Server } from "node:http";
import http from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { loadConfig } from "./config.js";
import { DemoGateway } from "./demoService.js";
import { ModelFailedError } from "./modelSource.js";
import type { TokenEvent } from "./types.js";
import { closeHarnesses, startHarness } from "./x402/httpHarness.js";

const upstreams: Server[] = [];

afterEach(async () => {
  await closeHarnesses();
  for (const server of upstreams) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  upstreams.length = 0;
});

type UpstreamRequest = { auth?: string; body: string };

async function startModel(completion: string | null): Promise<{
  url: string;
  requests: UpstreamRequest[];
}> {
  const requests: UpstreamRequest[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString("utf8");
    });
    req.on("end", () => {
      requests.push({ auth: req.headers.authorization, body });
      if (completion === null) {
        res.writeHead(503, { "Content-Type": "application/json" }).end("{}");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" }).end(completion);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  upstreams.push(server);
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("server has no port");
  return { url: `http://127.0.0.1:${address.port}`, requests };
}

describe("optional model adapter", () => {
  it("streams real model text token by token when the adapter is configured", async () => {
    const upstream = await startModel(
      JSON.stringify({ choices: [{ message: { content: "Live output from model" } }] }),
    );
    const config = loadConfig({
      DEMO_TOKEN_INTERVAL_MS: "0",
      MODEL_BASE_URL: upstream.url,
      MODEL_API_KEY: "test-key",
      MODEL_NAME: "demo-model",
    });
    const demo = new DemoGateway(config);
    expect(demo.info().mode.tokens).toBe("model");

    const challenge = await demo.startSession("explain");
    if (!challenge || challenge.billingMode !== "token") throw new Error("expected token session");
    expect(challenge.totalTokens).toBe(4);
    const first = demo.nextChunk(challenge.sessionId) as TokenEvent;
    expect(first.text).toBe("Live ");
    expect(upstream.requests[0]?.auth).toBe("Bearer test-key");
    expect(JSON.parse(upstream.requests[0]?.body ?? "{}")).toMatchObject({
      model: "demo-model",
      stream: false,
    });
    expect(await demo.settle(challenge.sessionId)).not.toBeNull();
  });

  it("refuses a model request that fails and frees the channel for the next try", async () => {
    const upstream = await startModel(null);
    const config = loadConfig({
      MODEL_BASE_URL: upstream.url,
      MODEL_API_KEY: "test-key",
    });
    const demo = new DemoGateway(config);
    await expect(demo.startSession("explain")).rejects.toThrow(ModelFailedError);
    await expect(demo.startSession("explain")).rejects.toThrow(ModelFailedError);
  });

  it("returns 502 model_failed on the demo stream route when the model fails", async () => {
    const upstream = await startModel(null);
    const harness = await startHarness({
      MODEL_BASE_URL: upstream.url,
      MODEL_API_KEY: "test-key",
    });
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=explain`);
    expect(response.status).toBe(502);
    expect(((await response.json()) as { code: string }).code).toBe("model_failed");
  });
});
