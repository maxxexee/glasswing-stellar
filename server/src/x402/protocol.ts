/** x402 v2 HTTP transport helpers and the Stellar channel open intent. */

import { Keypair } from "@stellar/stellar-sdk";
import { z } from "zod";

import type { BillingMode } from "../types.js";
import {
  GLASSWING_SCHEME,
  SpendControlError,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
  type PaymentRequirement,
  type PaymentResource,
} from "./types.js";

const MAX_HEADER_CHARS = 16_384;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const ACCOUNT_PATTERN = /^G[A-Z2-7]{55}$/;
const SIGNATURE_PATTERN = /^[0-9a-f]{128}$/i;

const RequirementSchema = z
  .object({
    scheme: z.string().min(1),
    network: z.string().min(1),
    amount: z.string().regex(/^\d+$/),
    asset: z.string().min(1),
    payTo: z.string().min(1),
    maxTimeoutSeconds: z.number().int().positive(),
    extra: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

const ResourceSchema = z
  .object({
    url: z.string().min(1),
    description: z.string().optional(),
    mimeType: z.string().optional(),
  })
  .strict();

const PaymentPayloadSchema = z
  .object({
    x402Version: z.literal(X402_VERSION),
    resource: ResourceSchema,
    accepted: RequirementSchema,
    payload: z
      .object({
        type: z.literal("stellar-channel-open"),
        wallet: z.string().regex(ACCOUNT_PATTERN),
        nonce: z.string().min(1).max(128),
        signature: z.string().regex(SIGNATURE_PATTERN),
      })
      .strict(),
  })
  .strict();

type OpenIntentBase = {
  network: string;
  asset: string;
  payTo: string;
  amount: string;
  channelAddress: string;
  commitmentKey: string;
  tokenDecimals: number;
  nonce: string;
  expiresAt: string;
  resourceUrl: string;
  presetId: string;
};

export type OpenIntent =
  | (OpenIntentBase & {
      billingMode: "token";
      pricePerTokenUnits: string;
      maxTokens: number;
    })
  | (OpenIntentBase & {
      billingMode: "second";
      pricePerSecondUnits: string;
      maxSeconds: number;
    });

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Compares two requirements independent of JSON key order. */
export function sameRequirement(left: PaymentRequirement, right: PaymentRequirement): boolean {
  return stableJson(left) === stableJson(right);
}

/** Base64-encodes an x402 header object. */
export function encodeHeader(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

/** Decodes and validates an x402 payment payload header. */
export function decodePaymentHeader(headerValue: string): PaymentPayload {
  const trimmed = headerValue.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_HEADER_CHARS || !BASE64_PATTERN.test(trimmed)) {
    throw new SpendControlError("payment_proof_invalid", "PAYMENT-SIGNATURE header is not valid base64.");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(trimmed, "base64").toString("utf8"));
  } catch (error) {
    throw new SpendControlError("payment_proof_invalid", `PAYMENT-SIGNATURE is not JSON: ${String(error)}`);
  }
  const parsed = PaymentPayloadSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new SpendControlError(
      "payment_proof_invalid",
      `PAYMENT-SIGNATURE failed schema validation: ${parsed.error.message}`,
    );
  }
  const payload: PaymentPayload = parsed.data;
  if (payload.accepted.scheme !== GLASSWING_SCHEME) {
    throw new SpendControlError("payment_proof_invalid", `Unsupported scheme ${payload.accepted.scheme}.`);
  }
  return payload;
}

/** Builds a standard x402 v2 PaymentRequired object. */
export function buildPaymentRequired(
  resource: PaymentResource,
  accepts: PaymentRequirement[],
  error?: string,
): PaymentRequired {
  return error === undefined
    ? { x402Version: X402_VERSION, resource, accepts }
    : { x402Version: X402_VERSION, error, resource, accepts };
}

export function extraString(requirement: PaymentRequirement, key: string): string {
  const value = requirement.extra[key];
  if (typeof value !== "string" || value === "") {
    throw new SpendControlError("malformed_requirement", `Requirement extra.${key} must be a string.`);
  }
  return value;
}

export function extraNumber(requirement: PaymentRequirement, key: string): number {
  const value = requirement.extra[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SpendControlError("malformed_requirement", `Requirement extra.${key} must be a number.`);
  }
  return value;
}

function billingModeFor(requirement: PaymentRequirement): BillingMode {
  return requirement.extra.billingMode === "second" ? "second" : "token";
}

/** Extracts canonical open intent fields from a server-issued requirement. */
export function openIntentFor(requirement: PaymentRequirement, resourceUrl: string): OpenIntent {
  const base = {
    network: requirement.network,
    asset: requirement.asset,
    payTo: requirement.payTo,
    amount: requirement.amount,
    channelAddress: extraString(requirement, "channelAddress"),
    commitmentKey: extraString(requirement, "commitmentKey"),
    tokenDecimals: extraNumber(requirement, "tokenDecimals"),
    nonce: extraString(requirement, "paymentId"),
    expiresAt: extraString(requirement, "expiresAt"),
    resourceUrl,
    presetId: extraString(requirement, "presetId"),
  };
  if (billingModeFor(requirement) === "second") {
    return {
      ...base,
      billingMode: "second",
      pricePerSecondUnits: extraString(requirement, "pricePerSecondUnits"),
      maxSeconds: extraNumber(requirement, "maxSeconds"),
    };
  }
  return {
    ...base,
    billingMode: "token",
    pricePerTokenUnits: extraString(requirement, "pricePerTokenUnits"),
    maxTokens: extraNumber(requirement, "maxTokens"),
  };
}

/** Canonical bytes an agent wallet signs to open one channel stream. */
export function buildOpenIntentMessage(intent: OpenIntent): Buffer {
  const lines = [
    "glasswing.x402.open.v1",
    `network=${intent.network}`,
    `asset=${intent.asset}`,
    `payTo=${intent.payTo}`,
    `amount=${intent.amount}`,
    `channelAddress=${intent.channelAddress}`,
    `commitmentKey=${intent.commitmentKey}`,
    `billingMode=${intent.billingMode}`,
    intent.billingMode === "second"
      ? `pricePerSecondUnits=${intent.pricePerSecondUnits}`
      : `pricePerTokenUnits=${intent.pricePerTokenUnits}`,
    intent.billingMode === "second"
      ? `maxSeconds=${intent.maxSeconds}`
      : `maxTokens=${intent.maxTokens}`,
    `tokenDecimals=${intent.tokenDecimals}`,
    `nonce=${intent.nonce}`,
    `expiresAt=${intent.expiresAt}`,
    `resourceUrl=${intent.resourceUrl}`,
    `presetId=${intent.presetId}`,
  ];
  return Buffer.from(lines.join("\n"), "utf8");
}

export function signOpenIntent(secretSeed: string, intent: OpenIntent): string {
  return Keypair.fromSecret(secretSeed).sign(buildOpenIntentMessage(intent)).toString("hex");
}

export function verifyOpenIntent(walletAddress: string, intent: OpenIntent, signatureHex: string): boolean {
  if (!SIGNATURE_PATTERN.test(signatureHex)) return false;
  try {
    return Keypair.fromPublicKey(walletAddress).verify(
      buildOpenIntentMessage(intent),
      Buffer.from(signatureHex, "hex"),
    );
  } catch {
    return false;
  }
}
