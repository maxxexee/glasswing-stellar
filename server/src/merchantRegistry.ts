/** Signed merchant records: a merchant proves control of its pay-to Stellar account. */

import { randomUUID } from "node:crypto";

import { Keypair } from "@stellar/stellar-sdk";

import type { Config } from "./config.js";

const SIGNATURE_BYTES = 64;
const DECIMAL = /^\d+(?:\.\d+)?$/;
const ACCOUNT_ID = /^G[A-Z2-7]{55}$/;

export type MerchantRecord = {
  id: string;
  name: string;
  url: string;
  payTo: string;
  asset: string;
  priceUsdc: string;
  itemId: string | null;
  description: string;
};

export type MerchantView = MerchantRecord & { proof: string; verified: true };

export type MerchantInput = {
  name: string;
  url: string;
  payTo: string;
  asset: string;
  priceUsdc: string;
  itemId?: string | null;
  description?: string;
  signature: string;
};

export class MerchantError extends Error {
  constructor(
    readonly code: "invalid_merchant" | "merchant_not_found",
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MerchantError";
  }
}

/** Canonical message a merchant signs with the key for its pay-to address. */
export function merchantRecordMessage(record: Omit<MerchantRecord, "id">): string {
  return [
    "Glasswing merchant record",
    `Name: ${record.name}`,
    `URL: ${record.url}`,
    `Pay To: ${record.payTo}`,
    `Asset: ${record.asset}`,
    `Price: ${record.priceUsdc}`,
    `Item: ${record.itemId ?? ""}`,
    `Description: ${record.description}`,
  ].join("\n");
}

function decodeSignature(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{128}$/.test(trimmed)) return Buffer.from(trimmed, "hex");
  const decoded = Buffer.from(trimmed, "base64");
  return decoded.length === SIGNATURE_BYTES ? decoded : null;
}

/** Verifies the signature against the Stellar account in payTo. */
export function verifyMerchantRecord(
  record: Omit<MerchantRecord, "id">,
  signature: string,
): boolean {
  if (!ACCOUNT_ID.test(record.payTo)) return false;
  if (record.name.trim() === "" || record.url.trim() === "") return false;
  if (!DECIMAL.test(record.priceUsdc)) return false;
  if (record.asset.trim() === "") return false;
  const bytes = decodeSignature(signature);
  if (!bytes) return false;
  try {
    return Keypair.fromPublicKey(record.payTo).verify(
      Buffer.from(merchantRecordMessage(record), "utf8"),
      bytes,
    );
  } catch {
    return false;
  }
}

function normalizeInput(input: MerchantInput): Omit<MerchantRecord, "id"> {
  if (typeof input.name !== "string" || typeof input.url !== "string") {
    throw new MerchantError("invalid_merchant", "Merchant name and URL are required.", 400);
  }
  if (typeof input.payTo !== "string" || !ACCOUNT_ID.test(input.payTo)) {
    throw new MerchantError("invalid_merchant", "payTo must be a Stellar account address.", 400);
  }
  if (typeof input.asset !== "string" || input.asset.trim() === "") {
    throw new MerchantError("invalid_merchant", "Merchant asset is required.", 400);
  }
  if (typeof input.priceUsdc !== "string" || !DECIMAL.test(input.priceUsdc)) {
    throw new MerchantError("invalid_merchant", "priceUsdc must be a decimal string.", 400);
  }
  if (/^https?:/i.test(input.url) === false && !input.url.startsWith("/")) {
    throw new MerchantError("invalid_merchant", "Merchant URL must be a path or http(s) URL.", 400);
  }
  const itemId =
    typeof input.itemId === "string" && input.itemId.trim() !== "" ? input.itemId.trim() : null;
  const description =
    typeof input.description === "string" ? input.description.trim().slice(0, 500) : "";
  return {
    name: input.name.trim().slice(0, 80),
    url: input.url.trim().slice(0, 500),
    payTo: input.payTo,
    asset: input.asset.trim().slice(0, 12),
    priceUsdc: input.priceUsdc,
    itemId,
    description,
  };
}

export class MerchantRegistry {
  private readonly records = new Map<string, MerchantView>();

  seed(record: MerchantRecord, signature: string): void {
    if (!verifyMerchantRecord(record, signature)) {
      throw new MerchantError("invalid_merchant", "Merchant address proof is invalid.", 400);
    }
    this.records.set(record.id, { ...record, proof: signature, verified: true });
  }

  register(input: MerchantInput): MerchantView {
    const record = normalizeInput(input);
    if (!verifyMerchantRecord(record, input.signature)) {
      throw new MerchantError(
        "invalid_merchant",
        "The signature does not prove control of the pay-to address.",
        400,
      );
    }
    const view: MerchantView = { ...record, id: randomUUID(), proof: input.signature, verified: true };
    this.records.set(view.id, view);
    return view;
  }

  list(): MerchantView[] {
    return [...this.records.values()];
  }

  get(id: string): MerchantView | null {
    return this.records.get(id) ?? null;
  }

  findInText(message: string): MerchantView | null {
    const text = message.toLowerCase();
    return (
      this.list().find(
        (merchant) =>
          text.includes(merchant.name.toLowerCase()) || text.includes(merchant.id.toLowerCase()),
      ) ?? null
    );
  }
}

/** Seeds one verified merchant record from the configured merchant key. */
export function seedConfiguredMerchant(registry: MerchantRegistry, config: Config): void {
  if (!config.MERCHANT_SECRET_KEY) return;
  const payTo = Keypair.fromSecret(config.MERCHANT_SECRET_KEY).publicKey();
  const record: Omit<MerchantRecord, "id"> = {
    name: "Glasswing demo merchant",
    url: "/api/x402/item?itemId=mpp-flow",
    payTo,
    asset: config.TOKEN_CODE,
    priceUsdc: config.PRICE_PER_ITEM_USDC,
    itemId: "mpp-flow",
    description: "Pre-made MPP payment flow diagram delivered after one x402 payment.",
  };
  const keypair = Keypair.fromSecret(config.MERCHANT_SECRET_KEY);
  const proof = keypair.sign(Buffer.from(merchantRecordMessage(record), "utf8")).toString("base64");
  registry.seed({ ...record, id: "demo-merchant" }, proof);
}
