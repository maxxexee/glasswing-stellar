/** Operator fee model summary for the API and dashboard. */

import type { Config } from "./config.js";
import type { FeeModelInfo } from "./types.js";

/** Describes the hosted fee rate and sweep rule configured for a new channel deploy. */
export function feeModelInfo(
  config: Pick<Config, "OPERATOR_FEE_BPS" | "OPERATOR_FEE_ADDRESS" | "FEE_SWEEP_MIN_USDC">,
): FeeModelInfo {
  const hosted = config.OPERATOR_FEE_BPS > 0;
  return {
    bps: config.OPERATOR_FEE_BPS,
    sweepMinUsdc: config.FEE_SWEEP_MIN_USDC,
    recipientConfigured: Boolean(config.OPERATOR_FEE_ADDRESS),
    hosted,
    note: hosted
      ? [
          `${config.OPERATOR_FEE_BPS} bps of settled merchant volume accrues in the channel contract.`,
          `It sweeps at ${config.FEE_SWEEP_MIN_USDC} USDC and is waived below that threshold on close.`,
        ].join(" ")
      : "Self-hosted profile: 0 bps operator fee.",
  };
}
