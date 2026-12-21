import type { BillingMode } from "./types.js";

/** Parses the optional billingMode query parameter. Missing means token mode. */
export function parseBillingMode(value: unknown): BillingMode | null {
  if (value === undefined || value === "") return "token";
  return value === "token" || value === "second" ? value : null;
}
