/** Spend control parsing and requirement checks, mirroring the CDP x402 guardrail order. */

import {
  DEFAULT_APPROACHING_THRESHOLDS,
  SpendControlError,
  type Amount,
  type PaymentRequirement,
  type ResolvedAmount,
  type ResolvedSpendControls,
  type SpendControlsConfig,
} from "./types.js";

const MS_PER_UNIT: Record<string, number> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};
const DURATION_PATTERN = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)\s*$/i;
const DEFAULT_MAX_LEDGER_ENTRIES = 10_000;

/** Parses a duration in milliseconds or shorthand such as 24h. */
export function parseDuration(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) {
      throw new SpendControlError("amount_unparseable", `Invalid duration: ${input}`);
    }
    return Math.floor(input);
  }
  const match = DURATION_PATTERN.exec(input);
  if (!match) {
    throw new SpendControlError("amount_unparseable", `Cannot parse duration: ${input}`, { input });
  }
  const numeric = Number(match[1]);
  const factor = MS_PER_UNIT[(match[2] ?? "").toLowerCase()] ?? 0;
  return Math.floor(numeric * factor);
}

/** Parses one atomic amount and checks that it is a non-negative integer. */
export function parseAmount(value: Amount["atomic"], asset?: string): ResolvedAmount {
  const raw = typeof value === "string" ? value.trim() : value;
  if (typeof raw === "string" && !/^\d+$/.test(raw)) {
    throw new SpendControlError("amount_unparseable", `Cannot parse amount: ${String(value)}`, {
      input: value,
    });
  }
  const atomic = typeof raw === "bigint" ? raw : BigInt(raw);
  if (atomic < 0n) {
    throw new SpendControlError("amount_unparseable", "Amount must not be negative", {
      input: String(value),
    });
  }
  return asset === undefined ? { atomic } : { atomic, asset: asset.trim() };
}

function allowedSet(values: string[] | undefined, key: (value: string) => string): Set<string> {
  if (!values || values.length === 0) return new Set();
  return new Set(values.map((value) => key(value.trim())));
}

function thresholdsFrom(values: number[] | undefined): number[] {
  const source = values && values.length > 0 ? values : DEFAULT_APPROACHING_THRESHOLDS;
  const valid = source.filter((threshold) => Number.isFinite(threshold) && threshold > 0 && threshold <= 1);
  return [...new Set(valid)].sort((left, right) => left - right);
}

/** Turns raw spend controls into a frozen, validated policy. */
export function resolveSpendControls(config: SpendControlsConfig): ResolvedSpendControls {
  const maxPerPayment = config.maxAmountPerPayment
    ? parseAmount(config.maxAmountPerPayment.atomic, config.maxAmountPerPayment.asset)
    : undefined;
  const maxCumulative = config.maxCumulativeSpend
    ? parseAmount(config.maxCumulativeSpend.atomic, config.maxCumulativeSpend.asset)
    : undefined;
  if (maxCumulative && maxCumulative.asset === undefined) {
    throw new SpendControlError(
      "amount_unparseable",
      "maxCumulativeSpend requires an asset because atomic units differ across tokens.",
    );
  }
  const windowMs =
    config.maxCumulativeSpendWindow === undefined
      ? undefined
      : parseDuration(config.maxCumulativeSpendWindow);
  const maxLedgerEntries = config.maxLedgerEntries ?? DEFAULT_MAX_LEDGER_ENTRIES;
  if (!Number.isInteger(maxLedgerEntries) || maxLedgerEntries <= 0) {
    throw new SpendControlError("configuration_invalid", "maxLedgerEntries must be a positive integer.");
  }
  return Object.freeze({
    maxAmountPerPayment: maxPerPayment,
    maxCumulativeSpend: maxCumulative as (ResolvedAmount & { asset: string }) | undefined,
    windowMs,
    allowedNetworks: allowedSet(config.allowedNetworks, (value) => value.toLowerCase()),
    allowedAssets: allowedSet(config.allowedAssets, (value) => value.trim()),
    allowedPayees: allowedSet(config.allowedPayees, (value) => value.trim()),
    approachingLimitThresholds: thresholdsFrom(config.approachingLimitThresholds),
    maxLedgerEntries,
  });
}

function requireText(value: string | undefined, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new SpendControlError("malformed_requirement", `Payment requirement is missing ${field}.`);
  }
  return value;
}

function requirementAmount(requirement: PaymentRequirement): bigint {
  if (!/^\d+$/.test(requirement.amount)) {
    throw new SpendControlError("amount_unparseable", `Bad requirement amount: ${requirement.amount}`, {
      input: requirement.amount,
    });
  }
  return BigInt(requirement.amount);
}

function checkAllowlists(controls: ResolvedSpendControls, requirement: PaymentRequirement): void {
  if (controls.allowedAssets.size > 0 && !controls.allowedAssets.has(requirement.asset)) {
    throw new SpendControlError("asset_not_allowed", "Payment asset is not on the allowlist.", {
      asset: requirement.asset,
      network: requirement.network,
      payTo: requirement.payTo,
    });
  }
  if (controls.allowedPayees.size > 0 && !controls.allowedPayees.has(requirement.payTo)) {
    throw new SpendControlError("payee_not_allowed", "Payment payee is not on the allowlist.", {
      asset: requirement.asset,
      network: requirement.network,
      payTo: requirement.payTo,
    });
  }
  if (controls.allowedNetworks.size > 0 && !controls.allowedNetworks.has(requirement.network.toLowerCase())) {
    throw new SpendControlError("network_not_allowed", "Payment network is not on the allowlist.", {
      asset: requirement.asset,
      network: requirement.network,
      payTo: requirement.payTo,
    });
  }
}

/**
 * Validates one x402 requirement against the policy before any signature.
 * Returns the atomic amount that the wallet would authorize.
 */
export function assertRequirementAllowed(
  controls: ResolvedSpendControls,
  requirement: PaymentRequirement,
): bigint {
  const scheme = requireText(requirement.scheme, "scheme");
  const network = requireText(requirement.network, "network");
  const asset = requireText(requirement.asset, "asset");
  const payTo = requireText(requirement.payTo, "payTo");
  if (!Number.isInteger(requirement.maxTimeoutSeconds) || requirement.maxTimeoutSeconds <= 0) {
    throw new SpendControlError("malformed_requirement", "maxTimeoutSeconds must be a positive integer.");
  }
  if (requirement.maxTimeoutSeconds > 3600) {
    throw new SpendControlError(
      "max_timeout_exceeded",
      `maxTimeoutSeconds ${requirement.maxTimeoutSeconds} exceeds 3600.`,
      { attempted: String(requirement.maxTimeoutSeconds), limit: "3600", network, asset, payTo },
    );
  }
  const normalized = { ...requirement, scheme, network, asset, payTo };
  checkAllowlists(controls, normalized);
  const atomic = requirementAmount(normalized);
  const cap = controls.maxAmountPerPayment;
  const capMatchesAsset = cap !== undefined && (cap.asset === undefined || cap.asset === asset);
  if (cap && capMatchesAsset && atomic > cap.atomic) {
    throw new SpendControlError(
      "per_payment_cap",
      `Payment ${atomic} exceeds per-payment cap ${cap.atomic}.`,
      { attempted: atomic.toString(), limit: cap.atomic.toString(), asset, network, payTo },
    );
  }
  return atomic;
}
