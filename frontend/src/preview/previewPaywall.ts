/** Preview paywall handlers: x402 item quote, demo-wallet proof, and paid delivery. */

import type { PaywallInfo, PaywallPurchase, PaywallReceipt, StreamRow } from "../api/types.js";
import { jsonResponse } from "./http.js";
import { ITEM_PRICE_USDC, ITEM_UNITS, PAYWALL_ITEMS } from "./paywallItems.js";
import { formatUnits } from "./units.js";
import type { createPreviewWallet } from "./walletMock.js";

const TESTNET_USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const QUOTE_TTL_MS = 5 * 60_000;

export type PaywallDeps = {
  channelAddress: string;
  simulatedNote: string;
  wallet: ReturnType<typeof createPreviewWallet>;
  pushRow: (row: StreamRow) => void;
  newId: () => string;
  newSignature: () => string;
};

type PreviewQuote = {
  itemId: string;
  required: Record<string, unknown>;
};

const quotes = new Map<string, PreviewQuote>();

function base64Json(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64Json(value: string): unknown {
  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (typeof body !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(body);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function randomHexSignature(): string {
  const bytes = new Uint8Array(64);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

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

export function previewItemQuote(itemId: string, deps: PaywallDeps): Response {
  const item = PAYWALL_ITEMS.find((entry) => entry.id === itemId);
  if (!item) {
    return jsonResponse(
      { code: "invalid_item", message: "Pick an item from GET /api/x402/items." },
      400,
    );
  }
  const view = deps.wallet.view();
  const paymentId = deps.newId();
  const resourceUrl = `/api/x402/item?itemId=${item.id}`;
  const required = {
    x402Version: 2,
    error: "PAYMENT-SIGNATURE header is required",
    resource: {
      url: resourceUrl,
      description: `Fixed price item: ${item.label}`,
      mimeType: item.mimeType,
    },
    accepts: [
      {
        scheme: "glasswing-channel",
        network: "stellar:testnet",
        amount: ITEM_UNITS.toString(),
        asset: TESTNET_USDC,
        payTo: view.policy.allowedPayees[0] ?? "",
        maxTimeoutSeconds: 300,
        extra: {
          settlementModel: "batch-settlement",
          settlement: "stellar-mpp-channel",
          delivery: "single",
          itemId: item.id,
          itemLabel: item.label,
          priceUsdc: ITEM_PRICE_USDC,
          priceUnits: ITEM_UNITS.toString(),
          tokenDecimals: 7,
          channelAddress: deps.channelAddress,
          commitmentKey: view.wallet.address,
          paymentId,
          expiresAt: String(Date.now() + QUOTE_TTL_MS),
        },
      },
    ],
  };
  quotes.set(paymentId, { itemId: item.id, required });
  return new Response(
    JSON.stringify({ code: "payment_required", message: "Send PAYMENT-SIGNATURE header." }),
    {
      status: 402,
      headers: {
        "Content-Type": "application/json",
        "PAYMENT-REQUIRED": base64Json(required),
      },
    },
  );
}

export function previewItemProof(
  body: BodyInit | null | undefined,
  deps: PaywallDeps,
): Response {
  const parsed = parseBody(body);
  const itemId = typeof parsed.itemId === "string" ? parsed.itemId : "";
  const paymentId = typeof parsed.paymentId === "string" ? parsed.paymentId : "";
  const quote = quotes.get(paymentId);
  if (!quote || quote.itemId !== itemId) {
    return jsonResponse(
      { code: "challenge_invalid", message: "No open item quote matches that paymentId." },
      400,
    );
  }
  const accepts = quote.required.accepts as Array<Record<string, unknown>>;
  const payload = {
    x402Version: 2,
    resource: quote.required.resource,
    accepted: accepts[0],
    payload: {
      type: "stellar-channel-open",
      wallet: deps.wallet.view().wallet.address,
      nonce: paymentId,
      signature: randomHexSignature(),
    },
  };
  return jsonResponse({ paymentSignature: base64Json(payload) });
}

export function previewItemPurchase(
  itemId: string,
  paymentSignature: string,
  deps: PaywallDeps,
): Response {
  const item = PAYWALL_ITEMS.find((entry) => entry.id === itemId);
  if (!item) {
    return jsonResponse(
      { code: "invalid_item", message: "Pick an item from GET /api/x402/items." },
      400,
    );
  }
  const payload = decodeBase64Json(paymentSignature) as
    | { payload?: { nonce?: unknown } }
    | null;
  const paymentId = typeof payload?.payload?.nonce === "string" ? payload.payload.nonce : "";
  const quote = quotes.get(paymentId);
  if (!quote || quote.itemId !== itemId) {
    return jsonResponse(
      { code: "challenge_invalid", message: "No open quote matches that paymentId." },
      400,
    );
  }
  quotes.delete(paymentId);
  if (!deps.wallet.canOpen()) {
    return jsonResponse(
      { code: "cumulative_cap", message: "Agent wallet rolling limit reached." },
      402,
    );
  }
  const paidAt = new Date().toISOString();
  const signature = deps.newSignature();
  const commitment = { amountUnits: ITEM_UNITS.toString(), signature };
  deps.wallet.beginSession();
  deps.wallet.settle(ITEM_UNITS, paidAt);
  deps.pushRow({
    id: `item:${paymentId}`,
    sessionId: paymentId,
    billingMode: "item",
    unitIndex: 1,
    units: 1,
    itemId: item.id,
    cumulativeUsdc: formatUnits(ITEM_UNITS),
    signature,
    createdAt: paidAt,
  });
  const receipt: PaywallReceipt = {
    id: paymentId,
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
  };
  return new Response(item.content, {
    status: 200,
    headers: {
      "Content-Type": item.mimeType,
      "PAYMENT-RESPONSE": base64Json({
        success: true,
        transaction: "",
        network: "stellar:testnet",
        payer: receipt.walletAddress,
        settlementMode: "simulated",
        receipt,
      }),
    },
  });
}

/** Runs the preview 402 quote, proof, and paid purchase path for the chat demo. */
export async function previewChatPurchase(deps: PaywallDeps): Promise<PaywallPurchase | null> {
  const item = PAYWALL_ITEMS.find((entry) => entry.id === "mpp-flow");
  if (!item) return null;
  const quote = previewItemQuote(item.id, deps);
  const required = decodeBase64Json(quote.headers.get("PAYMENT-REQUIRED") ?? "") as {
    accepts?: Array<{ extra?: { paymentId?: unknown } }>;
  } | null;
  const paymentId = required?.accepts?.[0]?.extra?.paymentId;
  if (typeof paymentId !== "string") return null;
  const proofResponse = previewItemProof(JSON.stringify({ itemId: item.id, paymentId }), deps);
  const proof = (await proofResponse.json()) as { paymentSignature?: unknown };
  if (typeof proof.paymentSignature !== "string") return null;
  const paid = previewItemPurchase(item.id, proof.paymentSignature, deps);
  const header = decodeBase64Json(paid.headers.get("PAYMENT-RESPONSE") ?? "") as {
    receipt?: PaywallReceipt;
  } | null;
  if (!header?.receipt) return null;
  return {
    item: {
      id: item.id,
      label: item.label,
      detail: item.detail,
      mimeType: item.mimeType,
      priceUsdc: ITEM_PRICE_USDC,
    },
    receipt: header.receipt,
    content: await paid.text(),
  };
}
