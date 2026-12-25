import type { Server } from "node:http";
import http from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { loadConfig } from "./config.js";
import { DemoGateway } from "./demoService.js";
import { ModelFailedError } from "./modelSource.js";
import { CUSTOM_PRESET_ID } from "./streamRequest.js";
import { tokenize } from "./tokenizer.js";
import type { ChallengeEvent, ReceiptEvent, StreamEvent, TokenEvent } from "./types.js";
import {
  closeHarnesses,
  decodeRequired,
  paymentHeader,
  startHarness,
} from "./x402/httpHarness.js";
import { PAYMENT_REQUIRED_HEADER, PAYMENT_SIGNATURE_HEADER } from "./x402/types.js";

const upstreams: Server[] = [];

afterEach(async () => {
  await closeHarnesses();
  for (const server of upstreams) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  upstreams.length = 0;
});

type UpstreamRequest = { auth?: string; body: string };
type ModelMode = "sse" | "json" | "fail";

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startModel(
  deltas: string[],
  mode: ModelMode = "sse",
  gapMs = 0,
): Promise<{ url: string; requests: UpstreamRequest[] }> {
  const requests: UpstreamRequest[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString("utf8");
    });
    req.on("end", () => {
      requests.push({ auth: req.headers.authorization, body });
      if (mode === "fail") {
        res.writeHead(503, { "Content-Type": "application/json" }).end("{}");
        return;
      }
      if (mode === "json") {
        const completion = JSON.stringify({
          choices: [{ message: { content: deltas.join("") } }],
        });
        res.writeHead(200, { "Content-Type": "application/json" }).end(completion);
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const writeDeltas = async (): Promise<void> => {
        for (const delta of deltas) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`);
          if (gapMs > 0) await pause(gapMs);
        }
        res.write("data: [DONE]\n\n");
        res.end();
      };
      void writeDeltas();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  upstreams.push(server);
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("server has no port");
  return { url: `http://127.0.0.1:${address.port}`, requests };
}

function modelEnv(url: string): Record<string, string> {
  return {
    DEMO_TOKEN_INTERVAL_MS: "0",
    MODEL_BASE_URL: url,
    MODEL_API_KEY: "test-key",
    MODEL_NAME: "demo-model",
  };
}

async function drainTokens(demo: DemoGateway, sessionId: string): Promise<TokenEvent[]> {
  const events: TokenEvent[] = [];
  while (true) {
    const event = await demo.nextChunk(sessionId);
    if (!event) break;
    if (event.type === "token") events.push(event);
  }
  return events;
}

function parseEvents(body: string): StreamEvent[] {
  return body
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block.startsWith("data: "))
    .map((block) => JSON.parse(block.slice("data: ".length)) as StreamEvent);
}

describe("live model adapter", () => {
  it("streams real model text token by token over SSE", async () => {
    const upstream = await startModel(["Live ", "output ", "from ", "model"]);
    const demo = new DemoGateway(loadConfig(modelEnv(upstream.url)));
    expect(demo.info().mode.tokens).toBe("model");
    expect(demo.info().prompt).toEqual({ enabled: true, maxChars: 500 });

    const challenge = await demo.startSession("explain");
    if (!challenge || challenge.billingMode !== "token") throw new Error("expected token session");
    expect(challenge.totalTokens).toBeNull();
    const first = (await demo.nextChunk(challenge.sessionId)) as TokenEvent;
    expect(first.text).toBe("Live");
    expect(upstream.requests[0]?.auth).toBe("Bearer test-key");
    expect(JSON.parse(upstream.requests[0]?.body ?? "{}")).toMatchObject({
      model: "demo-model",
      stream: true,
    });
    const rest = await drainTokens(demo, challenge.sessionId);
    const fullText = [first, ...rest].map((event) => event.text).join("");
    expect(fullText).toBe("Live output from model");
    expect([first, ...rest]).toHaveLength(tokenize("Live output from model").length);
    const receipt = await demo.settle(challenge.sessionId);
    expect(receipt?.receipt.outcome).toBe("completed");
  });

  it("bills second mode by real elapsed seconds of model output", async () => {
    const upstream = await startModel(["one ", "two ", "three", " four"], "sse", 60);
    const env = { ...modelEnv(upstream.url), DEMO_SECOND_INTERVAL_MS: "40" };
    const demo = new DemoGateway(loadConfig(env));
    const challenge = await demo.startSession("explain", "second");
    if (!challenge || challenge.billingMode !== "second") throw new Error("expected second session");
    expect(challenge.totalSeconds).toBeNull();
    const texts: string[] = [];
    const startedAt = Date.now();
    while (true) {
      const event = await demo.nextChunk(challenge.sessionId);
      if (!event) break;
      if (event.type === "tick") texts.push(event.text);
    }
    const elapsedMs = Date.now() - startedAt;
    const receipt = await demo.settle(challenge.sessionId);
    expect(receipt?.receipt.outcome).toBe("completed");
    if (!receipt || receipt.receipt.billingMode !== "second") throw new Error("expected second receipt");
    expect(texts.join("")).toBe("one two three four");
    expect(receipt.receipt.secondsDelivered).toBeGreaterThanOrEqual(3);
    expect(receipt.receipt.secondsDelivered).toBeLessThanOrEqual(5);
    expect(receipt.receipt.secondsDelivered * 40).toBeLessThanOrEqual(elapsedMs + 40);
    expect(Number(receipt.receipt.committedUsdc)).toBeCloseTo(
      receipt.receipt.secondsDelivered * 0.004,
      7,
    );
  });

  it("bills a fast second-mode answer as one second", async () => {
    const upstream = await startModel(["Fast ", "answer"], "sse", 0);
    const env = { ...modelEnv(upstream.url), DEMO_SECOND_INTERVAL_MS: "1000" };
    const demo = new DemoGateway(loadConfig(env));
    const challenge = await demo.startSession("explain", "second");
    if (!challenge || challenge.billingMode !== "second") throw new Error("expected second session");
    expect(challenge.totalSeconds).toBeNull();
    const event = await demo.nextChunk(challenge.sessionId);
    expect(event?.type).toBe("tick");
    expect(event?.text).toBe("Fast answer");
    expect(await demo.nextChunk(challenge.sessionId)).toBeNull();
    const receipt = await demo.settle(challenge.sessionId);
    if (!receipt || receipt.receipt.billingMode !== "second") throw new Error("expected second receipt");
    expect(receipt.receipt.secondsDelivered).toBe(1);
    expect(receipt.receipt.committedUsdc).toBe("0.004");
    expect(receipt.receipt.outcome).toBe("completed");
  });

  it("sends a custom prompt to the model and returns its live output", async () => {
    const upstream = await startModel(["Custom ", "reply"]);
    const demo = new DemoGateway(loadConfig(modelEnv(upstream.url)));
    const challenge = await demo.startSession(CUSTOM_PRESET_ID, "token", {
      prompt: "  Why is the sky blue?  ",
    });
    if (!challenge) throw new Error("expected custom session");
    const tokens = await drainTokens(demo, challenge.sessionId);
    expect(tokens.map((event) => event.text).join("")).toBe("Custom reply");
    const body = JSON.parse(upstream.requests[0]?.body ?? "{}") as {
      messages?: Array<{ content?: string }>;
    };
    expect(body.messages?.[0]?.content).toBe("Why is the sky blue?");
  });

  it("falls back to a JSON completion when the endpoint ignores stream mode", async () => {
    const upstream = await startModel(["Fallback ", "text"], "json");
    const demo = new DemoGateway(loadConfig(modelEnv(upstream.url)));
    const challenge = await demo.startSession("explain");
    if (!challenge) throw new Error("expected session");
    const tokens = await drainTokens(demo, challenge.sessionId);
    expect(tokens.map((event) => event.text).join("")).toBe("Fallback text");
  });

  it("refuses a model request that fails and frees the channel for the next try", async () => {
    const upstream = await startModel([], "fail");
    const demo = new DemoGateway(loadConfig(modelEnv(upstream.url)));
    await expect(demo.startSession("explain")).rejects.toThrow(ModelFailedError);
    await expect(demo.startSession("explain")).rejects.toThrow(ModelFailedError);
  });

  it("returns 502 model_failed on the demo stream route when the model fails", async () => {
    const upstream = await startModel([], "fail");
    const harness = await startHarness(modelEnv(upstream.url));
    const response = await fetch(`${harness.base}/api/demo/stream?presetId=explain`);
    expect(response.status).toBe(502);
    expect(((await response.json()) as { code: string }).code).toBe("model_failed");
  });

  it("streams a custom prompt over the demo route with real model output", async () => {
    const upstream = await startModel(["Live ", "answer"]);
    const harness = await startHarness(modelEnv(upstream.url));
    const prompt = "Explain channel mode in one line.";
    const response = await fetch(
      `${harness.base}/api/demo/stream?presetId=custom&prompt=${encodeURIComponent(prompt)}`,
    );
    expect(response.status).toBe(200);
    const events = parseEvents(await response.text());
    const challenge = events[0] as ChallengeEvent;
    expect(challenge.type).toBe("challenge");
    const tokens = events.filter((event): event is TokenEvent => event.type === "token");
    expect(tokens.map((event) => event.text).join("")).toBe("Live answer");
    const receipt = events.at(-1) as ReceiptEvent;
    expect(receipt.type).toBe("receipt");
    expect(receipt.receipt.outcome).toBe("completed");
    const body = JSON.parse(upstream.requests[0]?.body ?? "{}") as {
      messages?: Array<{ content?: string }>;
    };
    expect(body.messages?.[0]?.content).toBe(prompt);
  });

  it("quotes and streams a signed x402 custom prompt with the prompt bound to the quote", async () => {
    const upstream = await startModel(["Paid ", "live"]);
    const harness = await startHarness(modelEnv(upstream.url));
    const prompt = "Say paid live.";
    const quoteResponse = await fetch(
      `${harness.base}/api/x402/stream?presetId=custom&prompt=${encodeURIComponent(prompt)}`,
    );
    expect(quoteResponse.status).toBe(402);
    const required = decodeRequired(quoteResponse.headers.get(PAYMENT_REQUIRED_HEADER) ?? "");
    expect(required.resource.url).toContain(`prompt=${encodeURIComponent(prompt)}`);
    expect(required.accepts[0]?.extra.presetId).toBe("custom");
    const header = paymentHeader(harness, required);
    const paid = await fetch(
      `${harness.base}/api/x402/stream?presetId=custom&prompt=${encodeURIComponent(prompt)}`,
      { headers: { [PAYMENT_SIGNATURE_HEADER]: header } },
    );
    expect(paid.status).toBe(200);
    const events = parseEvents(await paid.text());
    const receipt = events.at(-1) as ReceiptEvent;
    expect(receipt.type).toBe("receipt");
    expect(receipt.receipt.outcome).toBe("completed");
    const body = JSON.parse(upstream.requests[0]?.body ?? "{}") as {
      messages?: Array<{ content?: string }>;
    };
    expect(body.messages?.[0]?.content).toBe(prompt);
  });

  it("rejects invalid prompts and custom prompts when no model is configured", async () => {
    const upstream = await startModel(["ok"]);
    const harness = await startHarness(modelEnv(upstream.url));
    const empty = await fetch(`${harness.base}/api/demo/stream?presetId=custom&prompt=%20%20`);
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { code: string }).code).toBe("invalid_prompt");
    const tooLong = await fetch(
      `${harness.base}/api/demo/stream?presetId=custom&prompt=${"x".repeat(501)}`,
    );
    expect(tooLong.status).toBe(400);
    const scripted = await startHarness();
    const unavailable = await fetch(`${scripted.base}/api/demo/stream?presetId=custom&prompt=hello`);
    expect(unavailable.status).toBe(503);
    expect(((await unavailable.json()) as { code: string }).code).toBe("model_unavailable");
  });
});
