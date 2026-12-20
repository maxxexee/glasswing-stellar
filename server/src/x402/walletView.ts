/** JSON view of the saved agent wallet policy and spend ledger. */

import { formatUnits } from "../metering.js";
import type { WalletSummary } from "./types.js";

export type WalletView = {
  wallet: WalletSummary["wallet"];
  policy: {
    savedLimitUsdc: string;
    windowMs: number;
    maxAmountPerPaymentUsdc: string | null;
    allowedNetworks: string[];
    allowedAssets: string[];
    allowedPayees: string[];
    approachingLimitThresholds: number[];
  };
  spend: {
    spentInWindowUsdc: string;
    pendingUsdc: string;
    remainingUsdc: string;
  };
  ledger: Array<{
    amountUsdc: string;
    asset: string;
    network: string;
    payTo: string;
    at: string;
  }>;
};

export function toWalletView(summary: WalletSummary, decimals: number): WalletView {
  return {
    wallet: summary.wallet,
    policy: {
      savedLimitUsdc: formatUnits(summary.limit.atomic, decimals),
      windowMs: summary.windowMs,
      maxAmountPerPaymentUsdc: summary.maxAmountPerPayment
        ? formatUnits(summary.maxAmountPerPayment.atomic, decimals)
        : null,
      allowedNetworks: summary.allowedNetworks,
      allowedAssets: summary.allowedAssets,
      allowedPayees: summary.allowedPayees,
      approachingLimitThresholds: summary.thresholds,
    },
    spend: {
      spentInWindowUsdc: formatUnits(summary.spentInWindow, decimals),
      pendingUsdc: formatUnits(summary.pending, decimals),
      remainingUsdc: formatUnits(summary.remaining, decimals),
    },
    ledger: summary.ledger.map((entry) => ({
      amountUsdc: formatUnits(entry.atomicAmount, decimals),
      asset: entry.asset,
      network: entry.network,
      payTo: entry.payTo,
      at: new Date(entry.at).toISOString(),
    })),
  };
}
