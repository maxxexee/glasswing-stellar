/** Durable demo state: settled session views, receipts, channel rows, and committed total. */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { SessionReceipt, SessionView, StreamRow } from "./types.js";

const STATE_VERSION = 1;
const SESSION_LIMIT = 200;

export type SessionState = {
  /** Channel contract address the saved state belongs to. */
  channelAddress: string;
  /** Channel-wide cumulative amount already settled or signed. */
  channelCommittedUnits: bigint;
  views: SessionView[];
  receipts: SessionReceipt[];
  rows: StreamRow[];
};

export interface SessionStore {
  /** Returns saved state, or null when nothing was saved yet. */
  load(): SessionState | null;
  save(state: SessionState): void;
}

/** Remembers one settled view and drops the oldest beyond the limit. */
export function rememberView(
  views: Map<string, SessionView>,
  id: string,
  view: SessionView,
): void {
  views.set(id, view);
  while (views.size > SESSION_LIMIT) {
    const oldest = views.keys().next().value;
    if (oldest === undefined) return;
    views.delete(oldest);
  }
}

/** File-backed demo state with atomic replace. Active streams are not persisted. */
export class JsonSessionStore implements SessionStore {
  constructor(private readonly path: string) {}

  load(): SessionState | null {
    if (!existsSync(this.path)) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.path, "utf8"));
    } catch (error) {
      throw new Error(`Session store ${this.path} is not valid JSON: ${String(error)}`);
    }
    const record = expectRecord(parsed, this.path);
    if (record.version !== STATE_VERSION) {
      throw new Error(`Session store ${this.path} has an unsupported version.`);
    }
    const committed = expectString(record.channelCommittedUnits, this.path, "channelCommittedUnits");
    if (!/^\d+$/.test(committed)) {
      throw new Error(`Session store ${this.path} has an invalid committed total.`);
    }
    const channelAddress =
      typeof record.channelAddress === "string" ? record.channelAddress : "";
    return {
      channelAddress,
      channelCommittedUnits: BigInt(committed),
      views: expectEntries<SessionView>(record.views, this.path, "views"),
      receipts: expectEntries<SessionReceipt>(record.receipts, this.path, "receipts"),
      rows: expectEntries<StreamRow>(record.rows, this.path, "rows"),
    };
  }

  save(state: SessionState): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${process.pid}.tmp`;
    const payload = {
      version: STATE_VERSION,
      channelAddress: state.channelAddress,
      channelCommittedUnits: state.channelCommittedUnits.toString(),
      views: state.views.slice(-SESSION_LIMIT),
      receipts: state.receipts.slice(-SESSION_LIMIT),
      rows: state.rows,
    };
    writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    renameSync(temporary, this.path);
  }
}

function expectRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Session store ${path} must contain an object.`);
  }
  return value as Record<string, unknown>;
}

function expectEntries<T>(value: unknown, path: string, field: string): T[] {
  if (!Array.isArray(value)) throw new Error(`Session store ${path} is missing ${field}.`);
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) {
      throw new Error(`Session store ${path} has a malformed entry in ${field}.`);
    }
  }
  return value as T[];
}

function expectString(value: unknown, path: string, field: string): string {
  if (typeof value !== "string") throw new Error(`Session store ${path} has an invalid ${field}.`);
  return value;
}
