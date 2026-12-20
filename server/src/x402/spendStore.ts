/** Durable spend ledger seams. JSON persistence covers one process restart; production needs a shared store. */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { LedgerEntry } from "./types.js";

export interface SpendStore {
  load(): LedgerEntry[];
  append(entry: LedgerEntry): void;
  remove(entry: LedgerEntry): void;
  prune(olderThanMs: number): void;
}

function sameEntry(left: LedgerEntry, right: LedgerEntry): boolean {
  return (
    left.at === right.at &&
    left.atomicAmount === right.atomicAmount &&
    left.asset === right.asset &&
    left.network === right.network &&
    left.payTo === right.payTo
  );
}

/** In-memory ledger. It resets on restart; use JsonSpendStore for a saved limit. */
export class MemorySpendStore implements SpendStore {
  private entries: LedgerEntry[] = [];

  load(): LedgerEntry[] {
    return this.entries.map((entry) => ({ ...entry }));
  }

  append(entry: LedgerEntry): void {
    this.entries.push({ ...entry });
  }

  remove(entry: LedgerEntry): void {
    const index = this.entries.findIndex((candidate) => sameEntry(candidate, entry));
    if (index >= 0) this.entries.splice(index, 1);
  }

  prune(olderThanMs: number): void {
    this.entries = this.entries.filter((entry) => entry.at >= olderThanMs);
  }
}

type StoredEntry = Omit<LedgerEntry, "atomicAmount"> & { atomicAmount: string };

function serialize(entries: readonly LedgerEntry[]): string {
  const rows: StoredEntry[] = entries.map((entry) => ({
    ...entry,
    atomicAmount: entry.atomicAmount.toString(),
  }));
  return `${JSON.stringify({ version: 1, entries: rows }, null, 2)}\n`;
}

function parseStored(raw: string, path: string): LedgerEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Spend store ${path} is not valid JSON: ${String(error)}`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`Spend store ${path} must contain an object.`);
  }
  const rows = (parsed as { entries?: unknown }).entries;
  if (!Array.isArray(rows)) throw new Error(`Spend store ${path} is missing entries.`);
  return rows.map((row, index) => {
    if (typeof row !== "object" || row === null) {
      throw new Error(`Spend store ${path} entry ${index} is malformed.`);
    }
    const record = row as Record<string, unknown>;
    const atomic = record.atomicAmount;
    if (
      typeof atomic !== "string" ||
      !/^\d+$/.test(atomic) ||
      typeof record.asset !== "string" ||
      typeof record.network !== "string" ||
      typeof record.payTo !== "string" ||
      typeof record.at !== "number" ||
      !Number.isFinite(record.at)
    ) {
      throw new Error(`Spend store ${path} entry ${index} has invalid fields.`);
    }
    return {
      atomicAmount: BigInt(atomic),
      asset: record.asset,
      network: record.network,
      payTo: record.payTo,
      at: record.at,
    };
  });
}

/** File-backed ledger with atomic replace. One writer process is assumed. */
export class JsonSpendStore implements SpendStore {
  constructor(private readonly path: string) {}

  load(): LedgerEntry[] {
    if (!existsSync(this.path)) return [];
    return parseStored(readFileSync(this.path, "utf8"), this.path);
  }

  append(entry: LedgerEntry): void {
    const entries = this.load();
    entries.push({ ...entry });
    this.write(entries);
  }

  remove(entry: LedgerEntry): void {
    const entries = this.load();
    const index = entries.findIndex((candidate) => sameEntry(candidate, entry));
    if (index < 0) return;
    entries.splice(index, 1);
    this.write(entries);
  }

  prune(olderThanMs: number): void {
    const entries = this.load();
    const kept = entries.filter((entry) => entry.at >= olderThanMs);
    if (kept.length !== entries.length) this.write(kept);
  }

  private write(entries: readonly LedgerEntry[]): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${process.pid}.tmp`;
    writeFileSync(temporary, serialize(entries), "utf8");
    renameSync(temporary, this.path);
  }
}
