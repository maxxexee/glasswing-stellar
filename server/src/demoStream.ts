import type { Request, Response } from "express";

import type { DemoGateway } from "./demoService.js";
import { sendError } from "./routes.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeEvent(res: Response, data: unknown): void {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function openStream(res: Response): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
}

/**
 * Streams a metered demo session as server-sent events. The client can abort at
 * any moment; the session keeps only the tokens that were already delivered.
 */
export async function runDemoStream(
  req: Request,
  res: Response,
  demo: DemoGateway,
  presetId: string,
): Promise<void> {
  const challenge = demo.startSession(presetId);
  if (!challenge) {
    sendError(res, 400, "invalid_preset", "Pick a preset from GET /api/demo.");
    return;
  }
  const sessionId = challenge.sessionId;
  openStream(res);
  writeEvent(res, challenge);
  let closed = false;
  let finished = false;
  req.on("close", () => {
    closed = true;
    if (!finished) demo.walkAway(sessionId);
  });
  const intervalMs = demo.tokenIntervalMs;
  while (!closed) {
    const event = demo.nextToken(sessionId);
    if (!event) break;
    writeEvent(res, event);
    if (intervalMs > 0) await sleep(intervalMs);
  }
  if (closed) {
    demo.walkAway(sessionId);
    return;
  }
  finished = true;
  const receipt = demo.settle(sessionId);
  if (receipt) writeEvent(res, receipt);
  res.end();
}
