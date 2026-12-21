import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import {
  buildItemIntentMessage,
  itemIntentFor,
  signItemIntent,
  verifyItemIntent,
} from "./itemIntent.js";
import {
  buildOpenIntentMessage,
  decodePaymentHeader,
  encodeHeader,
  openIntentFor,
  signOpenIntent,
  verifyOpenIntent,
} from "./protocol.js";
import {
  GLASSWING_SCHEME,
  SpendControlError,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequirement,
} from "./types.js";

const KEY = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 13));
const REQUIREMENT: PaymentRequirement = {
  scheme: GLASSWING_SCHEME,
  network: "stellar:testnet",
  amount: "200000",
  asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  payTo: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 14)).publicKey(),
  maxTimeoutSeconds: 300,
  extra: {
    settlementModel: "batch-settlement",
    settlement: "stellar-mpp-channel",
    presetId: "explain",
    pricePerTokenUnits: "1000",
    pricePerTokenUsdc: "0.0001",
    budgetUsdc: "0.02",
    tokenDecimals: 7,
    maxTokens: 200,
    totalTokens: 75,
    channelAddress: "CDRJSTGTQ235SGDLWYCFNPQABBMKV2Z6TKXXNDQRE5UG2VMPARYZ6DUX",
    commitmentKey: KEY.publicKey(),
    paymentId: "challenge-1",
    expiresAt: "1893456000000",
  },
};

describe("x402 transport helpers", () => {
  it("round-trips a signed payment payload through base64", () => {
    const intent = openIntentFor(REQUIREMENT, "/api/x402/stream?presetId=explain");
    const signature = signOpenIntent(KEY.secret(), intent);
    const payload: PaymentPayload = {
      x402Version: X402_VERSION,
      resource: { url: "/api/x402/stream?presetId=explain", mimeType: "text/event-stream" },
      accepted: REQUIREMENT,
      payload: {
        type: "stellar-channel-open",
        wallet: KEY.publicKey(),
        nonce: "challenge-1",
        signature,
      },
    };
    const decoded = decodePaymentHeader(encodeHeader(payload));
    expect(decoded.payload.wallet).toBe(KEY.publicKey());
    expect(decoded.accepted.extra.presetId).toBe("explain");
  });

  it("rejects bad base64 and malformed payloads", () => {
    expect(() => decodePaymentHeader("not base64!")).toThrowError(SpendControlError);
    const raw = Buffer.from(JSON.stringify({ x402Version: 1 })).toString("base64");
    expect(() => decodePaymentHeader(raw)).toThrowError(SpendControlError);
  });

  it("binds the open intent signature to every payment term", () => {
    const intent = openIntentFor(REQUIREMENT, "/api/x402/stream?presetId=explain");
    const signature = signOpenIntent(KEY.secret(), intent);
    expect(verifyOpenIntent(KEY.publicKey(), intent, signature)).toBe(true);
    expect(verifyOpenIntent(KEY.publicKey(), { ...intent, amount: "200001" }, signature)).toBe(false);
    expect(verifyOpenIntent(KEY.publicKey(), { ...intent, nonce: "challenge-2" }, signature)).toBe(false);
    expect(verifyOpenIntent(Keypair.random().publicKey(), intent, signature)).toBe(false);
    expect(buildOpenIntentMessage(intent).toString("utf8")).toContain("glasswing.x402.open.v1");
  });

  it("binds a fixed price item intent to amount, item, and resource", () => {
    const itemRequirement: PaymentRequirement = {
      ...REQUIREMENT,
      amount: "20000",
      extra: {
        ...REQUIREMENT.extra,
        delivery: "single",
        itemId: "mpp-flow",
        itemLabel: "MPP payment flow diagram",
        priceUsdc: "0.002",
        priceUnits: "20000",
      },
    };
    const resourceUrl = "/api/x402/item?itemId=mpp-flow";
    const intent = itemIntentFor(itemRequirement, resourceUrl);
    const signature = signItemIntent(KEY.secret(), intent);
    expect(verifyItemIntent(KEY.publicKey(), intent, signature)).toBe(true);
    expect(verifyItemIntent(KEY.publicKey(), { ...intent, amount: "20001" }, signature)).toBe(false);
    expect(verifyItemIntent(KEY.publicKey(), { ...intent, itemId: "x402-headers" }, signature)).toBe(
      false,
    );
    expect(verifyItemIntent(Keypair.random().publicKey(), intent, signature)).toBe(false);
    expect(buildItemIntentMessage(intent).toString("utf8")).toContain(
      "glasswing.x402.item.open.v1",
    );
  });
});
