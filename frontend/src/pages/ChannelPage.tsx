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
        <h2 className="card-title">Channel policy</h2>
        <span className="hint">stored in the contract</span>
      </div>
      <dl className="rules">
        <div><dt>Session budget</dt><dd>{amount(policy.sessionBudgetUsdc)} USDC</dd></div>
        <div><dt>Price per token</dt><dd>{policy.pricePerTokenUsdc} USDC</dd></div>
        <div><dt>Payee</dt><dd><Address value={policy.payee} head={10} tail={6} /></dd></div>
        <div>
          <dt>Commitment key</dt>
          <dd><code title={policy.commitmentKey}>{shortAddress(policy.commitmentKey, 10, 6)}</code></dd>
        </div>
        <div><dt>Refund delay</dt><dd>{policy.refundWaitingLedgers} ledgers</dd></div>
      </dl>
    </section>
  );
}

function StreamTable({ streams }: { streams: StreamRow[] }) {
  if (streams.length === 0) {
    return (
      <p className="muted">
        No commitments yet. <a className="link" href="#/terminal">Run the live terminal</a> to
        fill this table.
      </p>
    );
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr><th>Token</th><th className="right">Cumulative</th><th>Commitment signature</th><th>Time</th></tr>
        </thead>
        <tbody>
          {streams.map((row) => (
            <tr key={row.id}>
              <td>#{row.tokenIndex}</td>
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

function ChannelHeader({ view, onRefresh }: { view: ChannelView; onRefresh: () => void }) {
  return (
    <header className="page-head">
      <div>
        <a className="back" href="#/">&larr; All channels</a>
        <h1>{view.label}</h1>
        <Address value={view.address} href={view.explorerUrl} head={14} tail={8} />
        <p className="hint">
          Demo channel. Commitments are real ed25519 chancmmt signatures. Close is simulated
          until the contract is deployed, so there is no explorer link yet.
        </p>
      </div>
      <div className="page-head-actions">
        <a className="btn primary sm" href="#/terminal">Open terminal</a>
        <button type="button" className="btn sm" onClick={onRefresh}>Refresh</button>
      </div>
    </header>
  );
}

function ChannelKpis({ view }: { view: ChannelView }) {
  const used = Math.round(percent(view.committedUsdc, view.budgetUsdc));
  return (
    <div className="grid-3 stagger">
      <Kpi
        label="Session budget"
        value={amount(view.budgetUsdc)}
        unit="USDC"
        foot={`${view.status} on ${view.network}`}
      />
      <Kpi
        label="Committed in latest stream"
        value={amount(view.committedUsdc)}
        unit="USDC"
        foot={`${used}% of the budget`}
      />
      <Kpi
        label="Left in budget"
        value={amount(view.leftUsdc)}
        unit="USDC"
        foot={`${view.tokens} tokens delivered`}
      />
    </div>
  );
}

function LoadingPanel() {
  return (
    <div className="page">
      <a className="back" href="#/">&larr; All channels</a>
      <p className="muted">Reading the channel from the gateway…</p>
    </div>
  );
}

function ErrorPanel({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className="page">
      <a className="back" href="#/">&larr; All channels</a>
      <Notice kind="error" title="This channel could not be read">
        {message ?? "The gateway returned no channel."}
        <div className="notice-actions">
          <button type="button" className="btn sm" onClick={onRetry}>Retry</button>
        </div>
      </Notice>
    </div>
  );
}

export function ChannelPage({ address, onMutated }: { address: string; onMutated: () => void }) {
  const { view, streams, error, loading, reload } = useChannel(address);
  const refresh = () => {
    reload();
    onMutated();
  };
  if (loading && !view) return <LoadingPanel />;
  if (!view) return <ErrorPanel message={error} onRetry={refresh} />;
  return (
    <div className="page">
      <ChannelHeader view={view} onRefresh={refresh} />
      {error ? <Notice kind="error" title="The last refresh failed">{error}</Notice> : null}
      <ChannelKpis view={view} />
      <div className="split">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Stream rows</h2>
            <span className="hint">latest {streams.length} commitments, newest first</span>
          </div>
          <StreamTable streams={streams} />
        </section>
        <PolicyPanel view={view} />
      </div>
    </div>
  );
}
