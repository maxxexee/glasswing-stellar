import type { ChannelView, StreamRow } from "../api/types.js";
import { amount, percent, shortAddress, timestamp } from "../lib/format.js";
import { Address } from "../ui/Address.js";
import { Notice } from "../ui/Notice.js";
import { useChannel } from "./useChannel.js";

type KpiProps = { label: string; value: string; unit: string; foot: string };

function Kpi({ label, value, unit, foot }: KpiProps) {
  return (
    <section className="kpi">
      <div className="kpi-head"><span>{label}</span></div>
      <div className="kpi-value">{value}<small>{unit}</small></div>
      <div className="kpi-foot"><span>{foot}</span></div>
    </section>
  );
}

function PolicyPanel({ view }: { view: ChannelView }) {
  const policy = view.policy;
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Channel rules</h2>
        <span className="hint">stored in the contract</span>
      </div>
      <dl className="rules">
        <div><dt>Session budget</dt><dd>{amount(policy.sessionBudgetUsdc)} USDC</dd></div>
        <div><dt>Price per token</dt><dd>{policy.pricePerTokenUsdc} USDC</dd></div>
        <div><dt>Price per second</dt><dd>{policy.pricePerSecondUsdc} USDC</dd></div>
        <div><dt>Price per item</dt><dd>{policy.pricePerItemUsdc} USDC</dd></div>
        <div><dt>Provider</dt><dd><Address value={policy.payee} head={10} tail={6} /></dd></div>
        <div>
          <dt>Payment key</dt>
          <dd><code title={policy.commitmentKey}>{shortAddress(policy.commitmentKey, 10, 6)}</code></dd>
        </div>
        <div><dt>Refund wait</dt><dd>{policy.refundWaitingLedgers} ledgers</dd></div>
      </dl>
    </section>
  );
}

function rowUnit(row: StreamRow): string {
  if (row.billingMode === "second") return `${row.unitIndex}s`;
  if (row.billingMode === "item") return "item";
  return `#${row.unitIndex}`;
}

function StreamTable({ streams }: { streams: StreamRow[] }) {
  if (streams.length === 0) {
    return (
      <p className="muted">
        No payments yet. <a className="link" href="#/terminal">Try the live demo</a> to add
        payment activity.
      </p>
    );
  }
  return (
    <div
      className="table-wrap table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Payment activity table"
    >
      <table className="table">
        <thead>
          <tr><th>Unit</th><th className="right">Total paid</th><th>Payment proof</th><th>Time</th></tr>
        </thead>
        <tbody>
          {streams.map((row) => (
            <tr key={row.id}>
              <td title={row.itemId}>{rowUnit(row)}</td>
              <td className="right mono">{amount(row.cumulativeUsdc)} USDC</td>
              <td className="mono" title={row.signature}>{shortAddress(row.signature, 12, 8)}</td>
              <td>{timestamp(row.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChannelHeader({ view }: { view: ChannelView }) {
  return (
    <header className="page-head">
      <div>
        <a className="back" href="#/">&larr; All channels</a>
        <h1>{view.label}</h1>
        <Address value={view.address} href={view.explorerUrl} head={14} tail={8} />
        <p className="hint">
          {view.explorerUrl
            ? `Channel contract on ${view.network}. The gateway signs each payment proof and claims it on chain at close.`
            : "Simulated channel. No contract is deployed for this gateway, so there is no explorer link yet."}
        </p>
      </div>
      <div className="page-head-actions">
        <a className="btn primary sm" href="#/terminal">Try the live demo</a>
      </div>
    </header>
  );
}

function VaultCard() {
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">How the vault works</h2>
        <span className="hint">plain version</span>
      </div>
      <ul className="vault-list">
        <li>
          <span className="vault-num" aria-hidden="true">1</span>
          <p>The channel budget is held by the contract, separate from your wallet.</p>
        </li>
        <li>
          <span className="vault-num" aria-hidden="true">2</span>
          <p>Each stream adds a signed payment proof up to the budget limit.</p>
        </li>
        <li>
          <span className="vault-num" aria-hidden="true">3</span>
          <p>At close, the provider claims the latest proof on chain and the channel keeps the rest for the next session.</p>
        </li>
      </ul>
    </section>
  );
}

function ChannelKpis({ view }: { view: ChannelView }) {
  const used = Math.round(percent(view.committedUsdc, view.budgetUsdc));
  const status = `${view.status[0]?.toUpperCase() ?? ""}${view.status.slice(1)}`;
  return (
    <div className="grid-3 stagger">
      <Kpi
        label="Session budget"
        value={amount(view.budgetUsdc)}
        unit="USDC"
        foot={`${status} on ${view.network}`}
      />
      <Kpi
        label="Paid in latest session"
        value={amount(view.committedUsdc)}
        unit="USDC"
        foot={`${used}% of the budget`}
      />
      <Kpi
        label="Left in budget"
        value={amount(view.leftUsdc)}
        unit="USDC"
        foot={`${view.units} ${view.billingMode === "second" ? "seconds" : "tokens"} received`}
      />
    </div>
  );
}

function LoadingPanel() {
  return (
    <div className="page" aria-busy="true">
      <a className="back" href="#/">&larr; All channels</a>
      <div className="skeleton skeleton-line short" aria-hidden="true" />
      <div className="grid-3" aria-hidden="true">
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
      </div>
      <p className="sr-only" role="status">Loading channel...</p>
    </div>
  );
}

function ErrorPanel({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className="page">
      <a className="back" href="#/">&larr; All channels</a>
      <Notice kind="error" title="Could not load this channel">
        {message ?? "The gateway returned no channel."}
        <div className="notice-actions">
          <button type="button" className="btn sm" onClick={onRetry}>Try again</button>
        </div>
      </Notice>
    </div>
  );
}

export function ChannelPage({
  address,
  onMutated,
  refreshNonce = 0,
}: {
  address: string;
  onMutated: () => void;
  refreshNonce?: number;
}) {
  const { view, streams, error, loading } = useChannel(address, refreshNonce);
  if (loading && !view) return <LoadingPanel />;
  if (!view) return <ErrorPanel message={error} onRetry={onMutated} />;
  return (
    <div className="page" aria-busy={loading}>
      <ChannelHeader view={view} />
      {error ? <Notice kind="error" title="The last refresh failed">{error}</Notice> : null}
      <ChannelKpis view={view} />
      <div className="channel-grid">
        <section className="card activity-card">
          <div className="card-head">
            <h2 className="card-title">Payment activity</h2>
            <span className="hint">
              {loading ? "Refreshing..." : `latest ${streams.length} payments, newest first`}
            </span>
          </div>
          <StreamTable streams={streams} />
        </section>
        <div className="column">
          <PolicyPanel view={view} />
          <VaultCard />
        </div>
      </div>
    </div>
  );
}
