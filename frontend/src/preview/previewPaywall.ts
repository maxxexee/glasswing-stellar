/** Preview paywall handlers: fixed price demo items paid by the preview wallet. */

import type { PaywallInfo, PaywallPurchase, StreamRow } from "../api/types.js";
import { jsonResponse } from "./http.js";
import { ITEM_PRICE_USDC, ITEM_UNITS, PAYWALL_ITEMS } from "./paywallItems.js";
import { formatUnits } from "./units.js";
import type { createPreviewWallet } from "./walletMock.js";

export type PaywallDeps = {
  channelAddress: string;
  simulatedNote: string;
  wallet: ReturnType<typeof createPreviewWallet>;
  pushRow: (row: StreamRow) => void;
  newId: () => string;
  newSignature: () => string;
};

export function paywallInfo(simulatedNote: string): PaywallInfo {
  return {
    items: PAYWALL_ITEMS.map((item) => ({
      id: item.id,
      label: item.label,
      detail: item.detail,
      mimeType: item.mimeType,
      priceUsdc: ITEM_PRICE_USDC,
    })),
    mode: { content: "pre-made", settlement: "simulated", note: simulatedNote },
  };
}

export function buyPreviewItem(itemId: string, deps: PaywallDeps): Response {
  const item = PAYWALL_ITEMS.find((entry) => entry.id === itemId);
  if (!item) {
    return jsonResponse(
      { code: "invalid_item", message: "Pick an item from GET /api/x402/items." },
      400,
    );
  }
  if (!deps.wallet.canOpen()) {
    return jsonResponse(
      { code: "cumulative_cap", message: "Agent wallet rolling limit reached." },
      402,
    );
  }
  const paidAt = new Date().toISOString();
  const id = deps.newId();
  const signature = deps.newSignature();
  const commitment = { amountUnits: ITEM_UNITS.toString(), signature };
  deps.wallet.beginSession();
  deps.wallet.settle(ITEM_UNITS, paidAt);
  deps.pushRow({
    id: `item:${id}`,
    sessionId: id,
    billingMode: "item",
    unitIndex: 1,
    units: 1,
    itemId: item.id,
    cumulativeUsdc: formatUnits(ITEM_UNITS),
    signature,
    createdAt: paidAt,
  });
  const purchase: PaywallPurchase = {
    item: {
      id: item.id,
      label: item.label,
      detail: item.detail,
      mimeType: item.mimeType,
      priceUsdc: ITEM_PRICE_USDC,
    },
    receipt: {
      id,
      itemId: item.id,
      itemLabel: item.label,
      mimeType: item.mimeType,
      priceUsdc: ITEM_PRICE_USDC,
      channelAddress: deps.channelAddress,
      network: "testnet",
      walletAddress: deps.wallet.view().wallet.address,
      commitment,
      settlement: {
        mode: "simulated",
        txHash: null,
        ledger: null,
        closeEffectiveAtLedger: null,
        note: deps.simulatedNote,
      },
      paidAt,
    },
    content: item.content,
  };
  return jsonResponse({ purchase });
}

export function itemIdFromBody(body: BodyInit | null | undefined): string {
  if (typeof body !== "string") return "";
  try {
    const parsed = JSON.parse(body) as { itemId?: unknown };
    return typeof parsed.itemId === "string" ? parsed.itemId : "";
  } catch {
    return "";
  }
}
