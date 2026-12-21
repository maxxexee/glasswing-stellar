import type { BillingMode, SessionOutcome, SessionReceipt } from "../api/types.js";
import { amount, explorerTxUrl, shortAddress } from "../lib/format.js";

const OUTCOME_LABEL: Record<SessionOutcome, string> = {
  completed: "Answer complete",
  walked_away: "Walked away mid-answer",
  budget_exhausted: "Budget limit reached",
};

function PayoutValue({ receipt }: { receipt: SessionReceipt }) {
  if (receipt.settlement.mode === "simulated") return <>Simulated close</>;
  const txHash = receipt.settlement.txHash;
  if (!txHash) return <>On chain</>;
  const url = explorerTxUrl(receipt.network, txHash);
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

/** The close receipt: units received, amount owed, latest proof, and payout mode. */
export function ReceiptPanel({ receipt }: { receipt: SessionReceipt }) {
  const secondMode = receipt.billingMode === "second";
  return (
    <section className="card receipt-card">
      <div className="card-head">
        <h2 className="card-title">Receipt</h2>
        <span className={`tag ${receipt.outcome === "budget_exhausted" ? "out" : "ok"}`}>
          {OUTCOME_LABEL[receipt.outcome]}
        </span>
      </div>
      <div className="stat-strip receipt-strip">
        {secondMode ? (
          <>
            <div><dt>Seconds received</dt><dd>{receipt.secondsDelivered}</dd></div>
            <div><dt>Paid</dt><dd>{amount(receipt.committedUsdc)} USDC</dd></div>
            <div><dt>Left in budget</dt><dd>{amount(receipt.leftUsdc)} USDC</dd></div>
            <div><dt>Price per second</dt><dd>{receipt.pricePerSecondUsdc} USDC</dd></div>
          </>
        ) : (
          <>
            <div><dt>Tokens received</dt><dd>{receipt.tokensDelivered}</dd></div>
            <div><dt>Paid</dt><dd>{amount(receipt.committedUsdc)} USDC</dd></div>
            <div><dt>Left in budget</dt><dd>{amount(receipt.leftUsdc)} USDC</dd></div>
            <div><dt>Price per token</dt><dd>{receipt.pricePerTokenUsdc} USDC</dd></div>
          </>
        )}
      </div>
      <dl className="rules">
        <div>
          <dt>Latest payment proof</dt>
          <dd>
            <code title={receipt.latestCommitment.signature}>
              {shortAddress(receipt.latestCommitment.signature, 12, 8)}
            </code>
          </dd>
        </div>
        <div><dt>Proof amount</dt><dd>{receipt.latestCommitment.amountUnits} base units</dd></div>
        <div>
          <dt>Payout</dt>
          <dd><PayoutValue receipt={receipt} /></dd>
        </div>
      </dl>
      <div className="receipt-footer">
        <p className="hint">{receipt.settlement.note}</p>
        <a className="receipt-link" href={`#/channel/${encodeURIComponent(receipt.channelAddress)}`}>
          View channel &rarr;
        </a>
      </div>
    </section>
  );
}

export function ReceiptPlaceholder({ billingMode = "token" }: { billingMode?: BillingMode }) {
  const secondMode = billingMode === "second";
  const unit = secondMode ? "seconds" : "tokens";
  return (
    <section className="card receipt-card receipt-empty">
      <div className="card-head">
        <h2 className="card-title">Receipt</h2>
        <span className="hint">appears at close</span>
      </div>
      <p className="muted">
        When a stream ends or you walk away, this card shows {unit} received, amount paid,
        budget left, and payout mode.
      </p>
      <dl className="rules compact">
        <div><dt>{secondMode ? "Seconds received" : "Tokens received"}</dt><dd>-</dd></div>
        <div><dt>Paid</dt><dd>-</dd></div>
        <div><dt>Left in budget</dt><dd>-</dd></div>
      </dl>
      <p className="hint receipt-note">No wallet needed. Payout details appear at close.</p>
    </section>
  );
}
