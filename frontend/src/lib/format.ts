/** Display helpers. Amounts arrive as fixed point decimal strings. */

const GROUPED = new Intl.NumberFormat("en-US", { maximumFractionDigits: 7 });

export function amount(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? GROUPED.format(parsed) : value;
}

export function shortAddress(address: string, head = 10, tail = 6): string {
  if (address.length <= head + tail + 1) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

/** Explorer link for a settlement transaction, or null for a network without one. */
export function explorerTxUrl(network: string, txHash: string): string | null {
  if (txHash === "") return null;
  if (network === "mainnet") return `https://stellar.expert/explorer/public/tx/${txHash}`;
  if (network === "testnet") return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
  return null;
}

export function percent(used: string, total: string): number {
  const u = Number(used);
  const t = Number(total);
  if (!Number.isFinite(u) || !Number.isFinite(t) || t <= 0) return 0;
  return Math.min(100, Math.max(0, (u / t) * 100));
}

export function timestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
