/** Selects the latest on-chain settlement proof for the dashboard proof strip. */

import { explorerContractUrl, explorerTxUrl } from "./demoSupport.js";
import type { DemoProofInfo, Network, ProofSettlement, SessionReceipt } from "./types.js";

/** Explorer page for the channel contract when settlement is on chain. */
export function channelExplorerUrl(
  network: Network,
  channelAddress: string,
  settlementMode: "simulated" | "onchain",
): string | null {
  if (settlementMode !== "onchain") return null;
  return explorerContractUrl(network, channelAddress);
}

/** Builds proof strip data for the demo info response. */
export function proofInfo(
  network: Network,
  channelAddress: string,
  settlementMode: "simulated" | "onchain",
  receipts: Iterable<SessionReceipt>,
  lastItem: ProofSettlement | null,
): DemoProofInfo {
  return {
    channelExplorerUrl: channelExplorerUrl(network, channelAddress, settlementMode),
    latestSettlement: latestSettlement(network, receipts, lastItem),
  };
}

/** Builds the proof record for an on-chain paywall item settlement. */
export function itemSettlement(
  network: Network,
  txHash: string,
  amountUsdc: string,
  settledAt: string,
): ProofSettlement {
  return {
    kind: "item",
    txHash,
    explorerUrl: explorerTxUrl(network, txHash),
    amountUsdc,
    units: 1,
    billingMode: "item",
    settledAt,
  };
}

/** Returns the newest settled stream or item transaction from receipts and the last item sale. */
export function latestSettlement(
  network: Network,
  receipts: Iterable<SessionReceipt>,
  lastItem: ProofSettlement | null,
): ProofSettlement | null {
  let latest: ProofSettlement | null = lastItem;
  for (const receipt of receipts) {
    const txHash = receipt.settlement.txHash;
    if (!txHash) continue;
    const candidate: ProofSettlement = {
      kind: "stream",
      txHash,
      explorerUrl: explorerTxUrl(network, txHash),
      amountUsdc: receipt.committedUsdc,
      units: receipt.billingMode === "second" ? receipt.secondsDelivered : receipt.tokensDelivered,
      billingMode: receipt.billingMode,
      settledAt: receipt.endedAt,
    };
    if (!latest || candidate.settledAt > latest.settledAt) latest = candidate;
  }
  return latest;
}
