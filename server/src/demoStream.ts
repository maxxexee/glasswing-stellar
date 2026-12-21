import type { Request, Response } from "express";

import { PAYMENT_RESPONSE_HEADER } from "./x402/types.js";
import type { ChallengeEvent, MeteredChunkEvent, ReceiptEvent } from "./types.js";

export type MeteredStream = {
  sessionId: string;
  intervalMs: number;
  nextChunk(): MeteredChunkEvent | null;
  onClientGone(): void;
  settle(): Promise<ReceiptEvent | null>;
};

export type MeteredStreamOptions = {
  /** Builds the PAYMENT-RESPONSE trailer value from the final receipt. */
  closeHeader?: (receipt: ReceiptEvent) => string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeEvent(res: Response, data: unknown): void {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function openStream(res: Response, trailer: string | null): void {
  const headers: Record<string, string> = {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  };
  if (trailer) headers.Trailer = trailer;
  res.writeHead(200, headers);
  res.flushHeaders();
}

/**
 * Streams a metered session as server-sent events. The client can abort at any
 * moment; the session settles for delivered units only and releases the rest
 * of its reservation.
 */
export async function runMeteredStream(
  req: Request,
  res: Response,
  stream: MeteredStream,
  challenge: ChallengeEvent,
  options: MeteredStreamOptions = {},
): Promise<void> {
  openStream(res, options.closeHeader ? PAYMENT_RESPONSE_HEADER : null);
  writeEvent(res, challenge);
  let closed = false;
  let finished = false;
  const settleQuietly = (): void => {
    stream
      .settle()
      .catch((error: unknown) => {
        process.stderr.write(`stream ${stream.sessionId} settle failed: ${String(error)}\n`);
      });
  };
  const closeEarly = (): void => {
    if (finished) return;
    finished = true;
    stream.onClientGone();
    settleQuietly();
  };
  const onDisconnect = (): void => {
    closed = true;
    closeEarly();
  };
  req.on("aborted", onDisconnect);
  req.on("close", onDisconnect);
  res.on("close", onDisconnect);
  try {
    while (!closed && !res.destroyed) {
      const event = stream.nextChunk();
      if (!event) break;
      writeEvent(res, event);
      if (stream.intervalMs > 0) await sleep(stream.intervalMs);
    }
    if (closed) return;
    finished = true;
    const receipt = await stream.settle();
    if (receipt) {
      writeEvent(res, receipt);
      if (options.closeHeader) {
        res.addTrailers({ [PAYMENT_RESPONSE_HEADER]: options.closeHeader(receipt) });
      }
    }
    res.end();
  } catch (error) {
    process.stderr.write(`stream ${stream.sessionId} failed: ${String(error)}\n`);
    if (!finished) {
      finished = true;
      stream.onClientGone();
      settleQuietly();
    }
    if (!res.writableEnded) res.end();
  }
}
