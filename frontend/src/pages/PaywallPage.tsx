import { useState, type ReactNode } from "react";

import { api } from "../api/client.js";
import type { PaywallItemInfo, PaywallPurchase } from "../api/types.js";
import { messageOf } from "../lib/errors.js";
import { LimitsPanel } from "../ui/LimitsPanel.js";
import { Notice } from "../ui/Notice.js";
import {
  ItemPreview,
  ItemReceiptPanel,
  ItemReceiptPlaceholder,
  purchaseTrace,
} from "../ui/PaywallPanels.js";
import { TracePanel } from "../ui/TracePanel.js";
import { usePaywallInfo, useWalletLimits } from "../useGateway.js";

type ItemsCardProps = {
  items: PaywallItemInfo[];
  loading: boolean;
  buyingId: string | null;
  purchasedItemId: string | null;
  onBuy: (itemId: string) => void;
};

function ItemRow({
  item,
  buying,
  purchased,
  onBuy,
}: {
  item: PaywallItemInfo;
  buying: boolean;
  purchased: boolean;
  onBuy: (itemId: string) => void;
}) {
  return (
    <li className={`item-row${purchased ? " active" : ""}`}>
      <div className="item-main">
        <div className="item-label">{item.label}</div>
        <div className="item-detail">{item.detail}</div>
        <div className="item-meta">
          <span className="tag">{item.mimeType}</span>
          <span className="hint">{item.priceUsdc} USDC</span>
        </div>
      </div>
      <button
        type="button"
        className="btn primary sm"
        disabled={buying}
        onClick={() => onBuy(item.id)}
      >
        {buying ? <><span className="spinner" aria-hidden="true" /> Paying</> : "Pay once"}
      </button>
    </li>
  );
}

function ItemsCard({ items, loading, buyingId, purchasedItemId, onBuy }: ItemsCardProps) {
  let body: ReactNode;
  if (loading) {
    body = (
      <div role="status" aria-label="Loading items">
        <div className="skeleton skeleton-line" aria-hidden="true" />
        <div className="skeleton skeleton-line short" aria-hidden="true" />
      </div>
    );
  } else if (items.length === 0) {
    body = <p className="muted">No items are listed yet.</p>;
  } else {
    body = (
      <ul className="item-list">
        {items.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            buying={buyingId === item.id}
            purchased={purchasedItemId === item.id}
            onBuy={onBuy}
          />
        ))}
      </ul>
    );
  }
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Fixed price items</h2>
        <span className="hint">pre-made demo items · delivery once</span>
      </div>
      {body}
    </section>
  );
}

function PaywallHeader() {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow">x402 base · fixed price</div>
        <h1>Pay once. Get the item.</h1>
        <p className="lede">
          The base x402 loop: request, 402 price, signed proof, delivery. One price for one
          item, with the same wallet limits and channel ledger as a metered stream.
        </p>
      </div>
      <div className="page-head-actions">
        <a className="btn sm" href="#/terminal">Try a paid stream</a>
      </div>
    </header>
  );
}

function PaywallBanner({
  items,
  note,
  onchain,
}: {
  items: PaywallItemInfo[];
  note: string;
  onchain: boolean;
}) {
  const price = items[0]?.priceUsdc ?? "";
  return (
    <div className="demo-banner">
      <div className="demo-banner-modes">
        <span className="tag">pre-made item</span>
        <span className={`tag ${onchain ? "ok" : "warn"}`}>
          {onchain ? "on-chain settle" : "simulated close"}
        </span>
        <span className="tag">fixed price</span>
        <span className="hint">{price} USDC per item · one delivery per payment</span>
      </div>
      <p className="hint">{note}</p>
    </div>
  );
}

function PaywallNotices({
  error,
  loadError,
  onRetry,
}: {
  error: string | null;
  loadError: string | null;
  onRetry: () => void;
}) {
  return (
    <>
      {error ? (
        <Notice kind="error" title="The payment did not go through">{error}</Notice>
      ) : null}
      {loadError ? (
        <Notice kind="error" title="Could not load the items">
          {loadError}
          <div className="notice-actions">
            <button type="button" className="btn sm" onClick={onRetry}>Try again</button>
          </div>
        </Notice>
      ) : null}
    </>
  );
}

function usePurchase(onMutated: () => void) {
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [purchase, setPurchase] = useState<PaywallPurchase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const buy = async (itemId: string) => {
    if (buyingId) return;
    setBuyingId(itemId);
    setError(null);
    try {
      const result = await api.buyItem(itemId);
      setPurchase(result.purchase);
      onMutated();
    } catch (cause: unknown) {
      setError(messageOf(cause));
    } finally {
      setBuyingId(null);
    }
  };
  return { buyingId, purchase, error, buy };
}

export function PaywallPage({
  onMutated,
  refreshNonce = 0,
}: {
  onMutated: () => void;
  refreshNonce?: number;
}) {
  const paywall = usePaywallInfo(String(refreshNonce));
  const { buyingId, purchase, error, buy } = usePurchase(onMutated);
  const limits = useWalletLimits(`${purchase?.receipt.id ?? "none"}:${refreshNonce}`);
  const items = paywall.info?.items ?? [];

  return (
    <div className="page">
      <PaywallHeader />
      <PaywallNotices error={error} loadError={paywall.error} onRetry={paywall.reload} />
      {paywall.info ? (
        <PaywallBanner
          items={items}
          note={paywall.info.mode.note}
          onchain={paywall.info.mode.settlement === "onchain"}
        />
      ) : null}
      <div className="paywall-layout">
        <div className="paywall-column">
          <ItemsCard
            items={items}
            loading={!paywall.info && !paywall.error}
            buyingId={buyingId}
            purchasedItemId={purchase?.item.id ?? null}
            onBuy={(itemId) => void buy(itemId)}
          />
          <ItemPreview purchase={purchase} />
        </div>
        <div className="paywall-column">
          {purchase ? (
            <ItemReceiptPanel receipt={purchase.receipt} />
          ) : (
            <ItemReceiptPlaceholder />
          )}
          <LimitsPanel limits={limits.limits} error={limits.error} onRetry={limits.reload} />
        </div>
        <div className="paywall-trace">
          <TracePanel
            trace={purchase ? purchaseTrace(purchase) : []}
            empty="Pay for an item to see the 402 request, the signed proof, and the delivery."
          />
        </div>
      </div>
    </div>
  );
}
