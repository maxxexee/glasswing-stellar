import type { SessionOutcome, SessionReceipt } from "../api/types.js";
import { amount, shortAddress } from "../lib/format.js";

const OUTCOME_LABEL: Record<SessionOutcome, string> = {
  completed: "Answer complete",
  walked_away: "Walked away mid-answer",
  budget_exhausted: "Budget cap reached",
};

/** The close receipt: tokens delivered, amount owed, latest commitment, and settlement mode. */
export function ReceiptPanel({ receipt }: { receipt: SessionReceipt }) {
  const simulated = receipt.settlement.mode === "simulated";
  return (
    <section className="card receipt-card">
      <div className="card-head">
        <h2 className="card-title">Receipt</h2>
        <span className={`tag ${receipt.outcome === "budget_exhausted" ? "out" : "ok"}`}>
          {OUTCOME_LABEL[receipt.outcome]}
        </span>
      </div>
      <div className="stat-strip receipt-strip">
        <div><dt>Tokens delivered</dt><dd>{receipt.tokensDelivered}</dd></div>
        <div><dt>Paid</dt><dd>{amount(receipt.committedUsdc)} USDC</dd></div>
        <div><dt>Left in budget</dt><dd>{amount(receipt.leftUsdc)} USDC</dd></div>
        <div><dt>Price per token</dt><dd>{receipt.pricePerTokenUsdc} USDC</dd></div>
      </div>
      <dl className="rules">
        <div>
          <dt>Latest commitment</dt>
          <dd>
            <code title={receipt.latestCommitment.signature}>
              {shortAddress(receipt.latestCommitment.signature, 12, 8)}
            </code>
          </dd>
        </div>
        <div><dt>Commitment amount</dt><dd>{receipt.latestCommitment.amountUnits} base units</dd></div>
        <div>
          <dt>Settlement</dt>
          <dd>{simulated ? "SIMULATED CLOSE" : receipt.settlement.txHash ?? "on chain"}</dd>
        </div>
      </dl>
      <p className="hint">{receipt.settlement.note}</p>
      <div className="card-actions">
        <a className="link" href={`#/channel/${encodeURIComponent(receipt.channelAddress)}`}>
          Inspect the channel and its stream rows
        </a>
      </div>
    </section>
  );
}
