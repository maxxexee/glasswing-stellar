import { jsonResponse } from "./http.js";
import { previewChatPurchase, type PaywallDeps } from "./previewPaywall.js";

const DEMO_MERCHANT = {
  id: "demo-merchant",
  name: "Glasswing demo merchant",
  url: "/api/x402/item?itemId=mpp-flow",
  payTo: "GCVBLAF2DDGJZ5X2YP4M5R2G4K3QK2J5N4NQ5Z7D4N3E5W6Y7Z7PUKCH",
  asset: "USDC",
  priceUsdc: "0.002",
  itemId: "mpp-flow",
  description: "Pre-made MPP payment flow diagram delivered after one x402 payment.",
  proof: "00".repeat(64),
  verified: true as const,
};

function requestMessage(init?: RequestInit): string {
  if (typeof init?.body !== "string") return "";
  try {
    const parsed = JSON.parse(init.body) as { message?: unknown };
    return typeof parsed.message === "string" ? parsed.message : "";
  } catch {
    return "";
  }
}

/** Handles the preview merchant list and chat routes. Returns null for other routes. */
export async function handleMerchantMock(
  method: string,
  path: string,
  init: RequestInit | undefined,
  deps: PaywallDeps,
): Promise<Response | null> {
  if (method === "GET" && path === "/api/merchants") {
    return jsonResponse({ merchants: [DEMO_MERCHANT] });
  }
  if (method !== "POST" || path !== "/api/chat") return null;
  const message = requestMessage(init).toLowerCase();
  if (!message.includes(DEMO_MERCHANT.name.toLowerCase())) {
    return jsonResponse({
      reply: "No merchant matched that request. Available merchants: Glasswing demo merchant.",
      merchant: null,
      purchase: null,
    });
  }
  const purchase = await previewChatPurchase(deps);
  return jsonResponse({
    reply:
      "Glasswing demo merchant charged 0.002 USDC. Paid from the demo agent wallet " +
      "(simulated close). Delivered the MPP payment flow diagram.",
    merchant: DEMO_MERCHANT,
    purchase,
  });
}
