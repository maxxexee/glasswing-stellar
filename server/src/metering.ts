/** Fixed point USDC helpers and the metered pricing rules. */

export const USDC_DECIMALS = 7;

export function parseUnits(value: string, decimals: number): bigint {
  const [whole = "", fraction = ""] = value.split(".");
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction)) {
    throw new RangeError(`Not a decimal amount: ${value}`);
  }
  if (fraction.length > decimals) {
    throw new RangeError(`${value} has more than ${decimals} decimal places`);
  }
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}

export function formatUnits(value: bigint, decimals: number): string {
  if (value < 0n) throw new RangeError("amount must not be negative");
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction === "" ? whole.toString() : `${whole}.${fraction}`;
}

function positivePriceUnits(priceUsdc: string, decimals: number, label: string): bigint {
  const units = parseUnits(priceUsdc, decimals);
  if (units <= 0n) throw new RangeError(`price per ${label} must be positive`);
  return units;
}

/** Price of one token in base units. Rejects zero so a stream can never be free by accident. */
export function pricePerTokenUnits(priceUsdc: string, decimals = USDC_DECIMALS): bigint {
  return positivePriceUnits(priceUsdc, decimals, "token");
}

/** Price of one metered second in base units. Rejects zero for the same reason. */
export function pricePerSecondUnits(priceUsdc: string, decimals = USDC_DECIMALS): bigint {
  return positivePriceUnits(priceUsdc, decimals, "second");
}

/** Fixed price of one paywall item in base units. Rejects zero. */
export function pricePerItemUnits(priceUsdc: string, decimals = USDC_DECIMALS): bigint {
  return positivePriceUnits(priceUsdc, decimals, "item");
}

/** Tokens fully paid for by a cumulative commitment. The remainder carries to the next token. */
export function tokensFromCommitment(cumulative: bigint, pricePerToken: bigint): bigint {
  if (cumulative < 0n) throw new RangeError("cumulative amount must not be negative");
  if (pricePerToken <= 0n) throw new RangeError("price per token must be positive");
  return cumulative / pricePerToken;
}

/** A commitment fits when it is not negative and does not pass the session budget. */
export function fitsBudget(cumulative: bigint, budget: bigint): boolean {
  return cumulative >= 0n && cumulative <= budget;
}
