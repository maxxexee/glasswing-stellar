import type { StreamRow, VaultView } from "../api/types.js";
import { amount, percent, timestamp } from "../lib/format.js";
import { Address } from "../ui/Address.js";
import { Notice } from "../ui/Notice.js";
import { useStream } from "./useStream.js";

type StreamPageProps = {
  address: string;
  onMutated: () => void;
};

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

function PolicyPanel({ view }: { view: VaultView }) {
  const policy = view.policy;
  const payee = policy ? <Address value={policy.payee} head={10} tail={6} /> : "unknown";
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Policy</h2>
        <span className="hint">fixed in the contract</span>
      </div>
      <dl className="rules">
        <div><dt>Session budget</dt><dd>{policy ? `${amount(policy.sessionBudgetUsdc)} USDC` : "unknown"}</dd></div>
        <div><dt>Price per token</dt><dd>{policy ? `${policy.pricePerTokenUsdc} USDC` : "unknown"}</dd></div>
        <div><dt>Payee</dt><dd>{payee}</dd></div>
        <div><dt>Refund delay</dt><dd>{policy ? `${policy.refundWaitingLedgers} ledgers` : "unknown"}</dd></div>
      </dl>
    </section>
  );
}

function StreamTable({ streams }: { streams: StreamRow[] }) {
  if (streams.length === 0) return <p className="muted">No tokens streamed yet.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr><th>Token</th><th className="right">Cumulative</th><th>Signature</th><th>Time</th></tr>
        </thead>
        <tbody>
          {streams.map((row) => (
            <tr key={row.id}>
              <td>#{row.tokenIndex}</td>
              <td className="right mono">{amount(row.cumulativeUsdc)} USDC</td>
              <td className="mono">{row.signature}</td>
              <td>{timestamp(row.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StreamHeader({ view, onRefresh }: { view: VaultView; onRefresh: () => void }) {
  return (
    <header className="page-head">
      <div>
        <a className="back" href="#/">&larr; All vaults</a>
        <h1>{view.label}</h1>
        <Address value={view.address} href={view.explorerUrl} head={14} tail={8} />
      </div>
      <div className="page-head-actions">
        <button type="button" className="btn sm" onClick={onRefresh}>Refresh</button>
      </div>
    </header>
  );
}

function StreamKpis({ view }: { view: VaultView }) {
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
        label="Committed off chain"
        value={amount(view.committedUsdc)}
        unit="USDC"
        foot={`${used}% of the budget`}
      />
      <Kpi
        label="Left in session"
        value={amount(view.leftUsdc)}
        unit="USDC"
        foot={`${view.tokens} tokens streamed`}
      />
    </div>
  );
}

function StreamBody({
  view,
  streams,
  error,
  onRefresh,
}: {
  view: VaultView;
  streams: StreamRow[];
  error: string | null;
  onRefresh: () => void;
}) {
  return (
    <>
      <StreamHeader view={view} onRefresh={onRefresh} />
      {error ? <Notice kind="error" title="The last refresh failed">{error}</Notice> : null}
      <StreamKpis view={view} />
      <div className="split">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Stream</h2>
            <span className="hint">
              {view.tokens} tokens · {amount(view.committedUsdc)} USDC
            </span>
          </div>
          <StreamTable streams={streams} />
        </section>
        <PolicyPanel view={view} />
      </div>
    </>
  );
}

function LoadingPanel() {
  return (
    <div className="page">
      <a className="back" href="#/">&larr; All vaults</a>
      <p className="muted">Reading the vault from Stellar…</p>
    </div>
  );
}

function ErrorPanel({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className="page">
      <a className="back" href="#/">&larr; All vaults</a>
      <Notice kind="error" title="This vault could not be read">
        {message ?? "The gateway returned no vault."}
        <div className="notice-actions">
          <button type="button" className="btn sm" onClick={onRetry}>Retry</button>
        </div>
      </Notice>
    </div>
  );
}

export function StreamPage({ address, onMutated }: StreamPageProps) {
  const { view, streams, error, loading, reload } = useStream(address);
  const refresh = () => {
    reload();
    onMutated();
  };

  if (loading && !view) return <LoadingPanel />;
  if (!view) return <ErrorPanel message={error} onRetry={refresh} />;

  return (
    <div className="page">
      <StreamBody view={view} streams={streams} error={error} onRefresh={refresh} />
    </div>
  );
}
