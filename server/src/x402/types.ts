/** Shared types for the x402 limits layer. Field names follow the Coinbase CDP x402 SDK. */

import type { PaywallReceipt } from "../types.js";

export const X402_VERSION = 2 as const;
export const PAYMENT_REQUIRED_HEADER = "PAYMENT-REQUIRED";
export const PAYMENT_SIGNATURE_HEADER = "PAYMENT-SIGNATURE";
export const PAYMENT_RESPONSE_HEADER = "PAYMENT-RESPONSE";

/** Hard ceiling on resource-server payment timeouts, same value as the CDP SDK. */
export const MAX_PAYMENT_TIMEOUT_SECONDS = 3600;
export const DEFAULT_APPROACHING_THRESHOLDS: readonly number[] = [0.8, 0.95];

/** Glasswing uses the x402 v2 transport with a Stellar channel scheme. */
export const GLASSWING_SCHEME = "glasswing-channel";
export const SETTLEMENT_MODEL = "batch-settlement";

export type SpendControlErrorCode =
  | "per_payment_cap"
  | "cumulative_cap"
  | "already_applied"
  | "configuration_invalid"
  | "ledger_capacity_exceeded"
  | "network_not_allowed"
  | "asset_not_allowed"
  | "payee_not_allowed"
  | "amount_unparseable"
  | "malformed_requirement"
  | "max_timeout_exceeded"
  | "wallet_not_configured"
  | "payment_proof_invalid"
  | "challenge_invalid"
  | "reservation_not_found";

export type SpendControlErrorDetails = {
  attempted?: string;
  limit?: string;
  asset?: string;
  network?: string;
  payTo?: string;
  payer?: string;
  input?: unknown;
};

/** Thrown when a payment is blocked or malformed. Codes match the official SDK where shared. */
export class SpendControlError extends Error {
  constructor(
    readonly code: SpendControlErrorCode,
    message: string,
    readonly details: SpendControlErrorDetails = {},
  ) {
    super(message);
    this.name = "SpendControlError";
  }
}

export type Amount = {
  atomic: bigint | string;
  asset?: string;
};

export type ResolvedAmount = {
  atomic: bigint;
  asset?: string;
};

export type SpendControlsConfig = {
  maxAmountPerPayment?: Amount;
  maxCumulativeSpend?: Amount;
  maxCumulativeSpendWindow?: string | number;
  allowedNetworks?: string[];
  allowedAssets?: string[];
  allowedPayees?: string[];
  approachingLimitThresholds?: number[];
  maxLedgerEntries?: number;
};

export type ResolvedSpendControls = Readonly<{
  maxAmountPerPayment?: ResolvedAmount;
  maxCumulativeSpend?: ResolvedAmount & { asset: string };
  windowMs?: number;
  allowedNetworks: ReadonlySet<string>;
  allowedAssets: ReadonlySet<string>;
  allowedPayees: ReadonlySet<string>;
  approachingLimitThresholds: readonly number[];
  maxLedgerEntries: number;
}>;

/** One x402 payment option. Extra carries the Glasswing stream terms. */
export type PaymentRequirement = {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: Record<string, unknown>;
};

export type PaymentResource = {
  url: string;
  description?: string;
  mimeType?: string;
};

export type PaymentRequired = {
  x402Version: typeof X402_VERSION;
  error?: string;
  resource: PaymentResource;
  accepts: PaymentRequirement[];
};

export type ChannelOpenPayload = {
  type: "stellar-channel-open";
  wallet: string;
  nonce: string;
  signature: string;
};

export type PaymentPayload = {
  x402Version: typeof X402_VERSION;
  resource: PaymentResource;
  accepted: PaymentRequirement;
  payload: ChannelOpenPayload;
};

export type SettlementResponse = {
  success: boolean;
  errorReason?: string;
  transaction: string;
  network: string;
  payer: string;
  /** Set only on success headers. Simulated means no on-chain close exists yet. */
  settlementMode?: "simulated" | "onchain";
  /** Full item receipt on fixed price item delivery, so browser clients can render it. */
  receipt?: PaywallReceipt;
};

export type LedgerEntry = {
  atomicAmount: bigint;
  asset: string;
  network: string;
  payTo: string;
  at: number;
};

export type Reservation = {
  id: string;
  atomicAmount: bigint;
  asset: string;
  network: string;
  payTo: string;
  createdAt: number;
  expiresAt: number | null;
};

export type WalletSummary = {
  wallet: { id: string; name: string; address: string };
  limit: { atomic: bigint; asset: string };
  windowMs: number;
  maxAmountPerPayment?: ResolvedAmount;
  allowedNetworks: string[];
  allowedAssets: string[];
  allowedPayees: string[];
  thresholds: number[];
  spentInWindow: bigint;
  pending: bigint;
  remaining: bigint;
  ledger: LedgerEntry[];
};
