import { useCallback, useEffect, useState, type FormEvent } from "react";

import { api } from "../api/client.js";
import type { MerchantRecord, PaywallPurchase } from "../api/types.js";
import { messageOf } from "../lib/errors.js";
import { shortAddress } from "../lib/format.js";
import { Notice } from "../ui/Notice.js";
import { ItemPreview, ItemReceiptPanel } from "../ui/PaywallPanels.js";

function MerchantList({
  merchants,
  selectedId,
  onSelect,
}: {
  merchants: MerchantRecord[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  if (merchants.length === 0) {
    return <p className="muted">No verified merchant records are registered yet.</p>;
  }
  return (
    <ul className="item-list">
      {merchants.map((merchant) => (
        <li key={merchant.id} className={`item-row${merchant.id === selectedId ? " active" : ""}`}>
          <div className="item-main">
            <div className="item-label">{merchant.name}</div>
            <div className="item-detail">{merchant.description || merchant.url}</div>
            <div className="item-meta">
              <span className="tag ok">address proof verified</span>
              <span className="hint">
                {merchant.priceUsdc} {merchant.asset}
              </span>
              <span className="hint mono" title={merchant.payTo}>
                {shortAddress(merchant.payTo)}
              </span>
            </div>
          </div>
          <button type="button" className="btn sm" onClick={() => onSelect(merchant.id)}>
            Select
          </button>
        </li>
      ))}
    </ul>
  );
}

function ChatPanel({
  selected,
  message,
  reply,
  loading,
  onMessage,
  onSend,
}: {
  selected: MerchantRecord | null;
  message: string;
  reply: string;
  loading: boolean;
  onMessage: (value: string) => void;
  onSend: (event: FormEvent) => void;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Chat</h2>
        <span className="hint">x402 price then delivery</span>
      </div>
      <form className="form" onSubmit={onSend}>
        <label className="field">
          <span className="field-label">Request</span>
          <input
            className="input"
            value={message}
            onChange={(event) => onMessage(event.target.value)}
            placeholder={
              selected ? `Get me the item from ${selected.name}` : "Name a verified merchant"
            }
          />
        </label>
        <button type="submit" className="btn primary" disabled={loading}>
          {loading ? "Paying and delivering" : "Send request"}
        </button>
      </form>
      {reply ? (
        <p className="card-sub" role="status">
          {reply}
        </p>
      ) : (
        <p className="muted">
          Pick a merchant and send a request. The bot returns the price, the payment receipt,
          and the delivered item.
        </p>
      )}
    </section>
  );
}

function useMerchantChat(onMutated: () => void) {
  const [merchants, setMerchants] = useState<MerchantRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [purchase, setPurchase] = useState<PaywallPurchase | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    api
      .merchants()
      .then((body) => {
        setMerchants(body.merchants);
        setSelectedId((current) => current || body.merchants[0]?.id || "");
        setError(null);
      })
      .catch((cause: unknown) => setError(messageOf(cause)));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const selected = merchants.find((merchant) => merchant.id === selectedId) ?? null;

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const text = message.trim() || (selected ? `Get me the item from ${selected.name}` : "");
    if (text === "") return;
    setLoading(true);
    setError(null);
    setReply("");
    setPurchase(null);
    try {
      const next = await api.chat(text);
      setReply(next.reply);
      if (next.purchase) {
        setPurchase(next.purchase);
        onMutated();
      }
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  };
  return {
    merchants,
    selectedId,
    setSelectedId,
    selected,
    message,
    setMessage,
    reply,
    loading,
    error,
    purchase,
    send,
  };
}

export function ChatPage({ onMutated }: { onMutated: () => void }) {
  const chat = useMerchantChat(onMutated);
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Merchant chat</div>
          <h1>Ask for an item. Pay from the channel.</h1>
          <p className="lede">
            The bot finds a verified merchant record, reads the x402 price, pays from the demo
            agent wallet, and returns the delivery in the same reply.
          </p>
        </div>
      </header>

      {chat.error ? (
        <Notice kind="error" title="The request did not complete">{chat.error}</Notice>
      ) : null}

      <div className="paywall-grid">
        <div className="paywall-main">
          <section className="card">
            <div className="card-head">
              <h2 className="card-title">Verified merchants</h2>
              <span className="hint">signed by pay-to key</span>
            </div>
            <MerchantList
              merchants={chat.merchants}
              selectedId={chat.selectedId}
              onSelect={chat.setSelectedId}
            />
          </section>
          <ChatPanel
            selected={chat.selected}
            message={chat.message}
            reply={chat.reply}
            loading={chat.loading}
            onMessage={chat.setMessage}
            onSend={chat.send}
          />
        </div>
        <div className="paywall-side">
          {chat.purchase ? <ItemReceiptPanel receipt={chat.purchase.receipt} /> : null}
          <ItemPreview purchase={chat.purchase} />
        </div>
      </div>
    </div>
  );
}
