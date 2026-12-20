const DECIMALS = 7;

/** Formats base units as a plain USDC decimal string for the preview. */
export function formatUnits(units: bigint): string {
  const scale = 10n ** BigInt(DECIMALS);
  const whole = units / scale;
  const frac = (units % scale).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}
