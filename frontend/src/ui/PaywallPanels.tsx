import type { PaywallPurchase, PaywallReceipt } from "../api/types.js";
import { amount, shortAddress } from "../lib/format.js";
import type { TraceEntry } from "../pages/terminalState.js";
import { PayoutValue } from "./PayoutValue.js";

function closeLabel(receipt: PaywallReceipt): string {
  return receipt.settlement.mode === "simulated" ? "simulated close" : "settled on chain";
}

/** Payment trace for one fixed price purchase: quote, signed proof, delivery. */
export function purchaseTrace(purchase: PaywallPurchase): TraceEntry[] {
  const { receipt, item } = purchase;
  return [
    {
      id: 1,
      mark: "402",
      title: "402 fixed price request",
      detail: `${receipt.priceUsdc} USDC · ${item.label} · one delivery`,
      tone: "info",
    },
    {
      id: 2,
      mark: "SIGN",
      title: "Payment proof signed and verified",
      detail: `${receipt.priceUsdc} USDC · ${receipt.commitment.amountUnits} base units`,
      tone: "ok",
    },
    {
      id: 3,
      mark: "PAID",
      title: "Item delivered",
      detail: `${receipt.priceUsdc} USDC paid · ${closeLabel(receipt)}`,
      tone: "ok",
    },
  ];
}

export function ItemPreview({ purchase }: { purchase: PaywallPurchase | null }) {
  if (!purchase) {
    return (
      <section className="card artifact-card">
        <div className="card-head">
          <h2 className="card-title">Delivered item</h2>
          <span className="hint">one delivery</span>
        </div>
        <p className="muted">
          Pay for an item to see the delivery here. One payment returns the whole item with a
          success header and a receipt.
        </p>
      </section>
    );
  }
  const isImage = purchase.item.mimeType.startsWith("image/");
  return (
    <section className="card artifact-card">
      <div className="card-head">
        <h2 className="card-title">Delivered item</h2>
        <span className="hint">{purchase.item.mimeType} · one delivery</span>
      </div>
      {isImage ? (
        <div className="artifact-frame">
          <img
            className="artifact-image"
            src={`data:${purchase.item.mimeType};charset=utf-8,${encodeURIComponent(purchase.content)}`}
            alt={purchase.item.label}
          />
        </div>
      ) : (
        <pre className="artifact-code" tabIndex={0} aria-label={`${purchase.item.label} content`}>
          {purchase.content}
        </pre>
      )}
    </section>
  );
}

export function ItemReceiptPanel({ receipt }: { receipt: PaywallReceipt }) {
  return (
    <section className="card receipt-card">
      <div className="card-head">
        <h2 className="card-title">Receipt</h2>
        <span className="tag ok">Paid once</span>
      </div>
      <div className="stat-strip receipt-strip">
        <div><dt>Paid</dt><dd>{amount(receipt.priceUsdc)} USDC</dd></div>
        <div><dt>Deliveries</dt><dd>1</dd></div>
        <div><dt>Price per item</dt><dd>{receipt.priceUsdc} USDC</dd></div>
        <div>
          <dt>Payout</dt>
          <dd><PayoutValue settlement={receipt.settlement} network={receipt.network} /></dd>
        </div>
      </div>
      <dl className="rules">
        <div><dt>Item</dt><dd>{receipt.itemLabel}</dd></div>
        <div>
          <dt>Payment id</dt>
          <dd><code title={receipt.id}>{shortAddress(receipt.id, 12, 8)}</code></dd>
        </div>
        <div>
          <dt>Payment proof</dt>
          <dd>
            <code title={receipt.commitment.signature}>
              {shortAddress(receipt.commitment.signature, 12, 8)}
            </code>
          </dd>
        </div>
        <div><dt>Proof amount</dt><dd>{receipt.commitment.amountUnits} base units</dd></div>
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

export function ItemReceiptPlaceholder() {
  return (
    <section className="card receipt-card receipt-empty">
      <div className="card-head">
        <h2 className="card-title">Receipt</h2>
        <span className="hint">appears after one payment</span>
      </div>
      <p className="muted">
        Pay once for an item to see the fixed price paid, the payment proof, and the payout mode.
      </p>
      <dl className="rules compact">
        <div><dt>Paid</dt><dd>-</dd></div>
        <div><dt>Deliveries</dt><dd>-</dd></div>
        <div><dt>Payout</dt><dd>-</dd></div>
      </dl>
      <p className="hint receipt-note">No wallet needed. Payout mode appears on the receipt.</p>
    </section>
  );
}
