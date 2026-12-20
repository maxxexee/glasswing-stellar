import type { Request, Response } from "express";

import type { ChallengeEvent, ReceiptEvent, TokenEvent } from "./types.js";

export type MeteredStream = {
  sessionId: string;
  intervalMs: number;
  nextToken(): TokenEvent | null;
  onClientGone(): void;
  settle(): ReceiptEvent | null;
};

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
 * Streams a metered session as server-sent events. The client can abort at any
 * moment; the session settles for delivered tokens only and releases the rest
 * of its reservation.
 */
export async function runMeteredStream(
  req: Request,
  res: Response,
  stream: MeteredStream,
  challenge: ChallengeEvent,
): Promise<void> {
  openStream(res);
  writeEvent(res, challenge);
  let closed = false;
  let finished = false;
  const closeEarly = (): void => {
    if (finished) return;
    finished = true;
    stream.onClientGone();
    stream.settle();
  };
  req.on("close", () => {
    closed = true;
    closeEarly();
  });
  try {
    while (!closed) {
      const event = stream.nextToken();
      if (!event) break;
      writeEvent(res, event);
      if (stream.intervalMs > 0) await sleep(stream.intervalMs);
    }
    if (closed) return;
    finished = true;
    const receipt = stream.settle();
    if (receipt) writeEvent(res, receipt);
    res.end();
  } catch (error) {
    process.stderr.write(`stream ${stream.sessionId} failed: ${String(error)}\n`);
    closeEarly();
    if (!res.writableEnded) res.end();
  }
}
