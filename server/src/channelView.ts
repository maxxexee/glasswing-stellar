/** Builds one channel detail view from gateway state and the newest session snapshot. */

import { DEMO_LABEL } from "./demoSupport.js";
import { formatUnits, parseUnits } from "./metering.js";
import type { SessionSnapshot } from "./meteredSession.js";
import type { ChannelView, Network, SessionView } from "./types.js";

const REFUND_WAITING_LEDGERS = 17_280;

export type ChannelViewInput = {
  channelAddress: string;
  network: Network;
  owner: string;
  merchant: string;
  budgetUsdc: string;
  budgetUnitsValue: bigint;
  priceUsdc: string;
  priceSecondUsdc: string;
  priceItemUsdc: string;
  commitmentPublicKey: string;
  decimals: number;
  explorerUrl: string | null;
  latest: SessionSnapshot | null;
  settled: SessionView | null;
};

function committedUnits(
  latest: SessionSnapshot | null,
  settled: SessionView | null,
  decimals: number,
): bigint {
  if (latest) return latest.committedUnits;
  return settled ? parseUnits(settled.committedUsdc, decimals) : 0n;
}

function withdrawnUnits(
  latest: SessionSnapshot | null,
  settled: SessionView | null,
  committed: bigint,
): bigint {
  if (latest) return latest.phase === "settled" ? committed : 0n;
  return settled ? committed : 0n;
}

function unitsDelivered(latest: SessionSnapshot | null, settled: SessionView | null): number {
  if (latest) return latest.unitsDelivered;
  if (!settled) return 0;
  return settled.billingMode === "second" ? settled.secondsDelivered : settled.tokensDelivered;
}

/** Returns the channel view with committed, withdrawn, and remaining amounts. */
export function buildChannelView(input: ChannelViewInput): ChannelView {
  const committed = committedUnits(input.latest, input.settled, input.decimals);
  const withdrawn = withdrawnUnits(input.latest, input.settled, committed);
  const left = input.budgetUnitsValue > committed ? input.budgetUnitsValue - committed : 0n;
  const billingMode = input.latest?.billingMode ?? input.settled?.billingMode ?? "token";
  return {
    address: input.channelAddress,
    label: DEMO_LABEL,
    network: input.network,
    status: "open",
    explorerUrl: input.explorerUrl,
    owner: input.owner,
    merchant: input.merchant,
    budgetUsdc: input.budgetUsdc,
    committedUsdc: formatUnits(committed, input.decimals),
    withdrawnUsdc: formatUnits(withdrawn, input.decimals),
    leftUsdc: formatUnits(left, input.decimals),
    billingMode,
    units: unitsDelivered(input.latest, input.settled),
    policy: {
      sessionBudgetUsdc: input.budgetUsdc,
      pricePerTokenUsdc: input.priceUsdc,
      pricePerSecondUsdc: input.priceSecondUsdc,
      pricePerItemUsdc: input.priceItemUsdc,
      payee: input.merchant,
      refundWaitingLedgers: REFUND_WAITING_LEDGERS,
      commitmentKey: input.commitmentPublicKey,
    },
  };
}
