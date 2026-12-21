import type { Network, SettlementView } from "../api/types.js";
import { explorerTxUrl, shortAddress } from "../lib/format.js";

/** Payout cell for a receipt: simulated close, or the on-chain settlement transaction. */
export function PayoutValue({
  settlement,
  network,
}: {
  settlement: SettlementView;
  network: Network;
}) {
  if (settlement.mode === "simulated") return <>Simulated close</>;
  const txHash = settlement.txHash;
  if (!txHash) return <>On chain</>;
  const url = explorerTxUrl(network, txHash);
  const code = <code title={txHash}>{shortAddress(txHash, 8, 8)}</code>;
  return (
    <>
      On chain ·{" "}
      {url ? (
        <a className="link" href={url} target="_blank" rel="noreferrer">
          {code}
        </a>
      ) : (
        code
      )}
    </>
  );
}
