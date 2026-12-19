import type { Health, VaultSummary } from "../api/types.js";
import { Notice } from "../ui/Notice.js";
import { timestamp } from "../lib/format.js";

type VaultsPageProps = {
  vaults: VaultSummary[];
  health: Health | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

function EmptyState() {
  return (
    <div className="empty-state">
      <div className="empty-icon">+</div>
      <h2>No vaults yet</h2>
      <p className="lede">
        A vault is a Stellar payment channel with a session budget and one allowlisted provider.
        Open one, or try the demo vault with test USDC.
      </p>
      <div className="page-head-actions">
        <a className="btn primary" href="#/vault/demo">Open the demo vault</a>
      </div>
    </div>
  );
}

function VaultCard({ vault }: { vault: VaultSummary }) {
  return (
    <a className="vault-card" href={`#/vault/${encodeURIComponent(vault.address)}`}>
      <div className="vault-card-head">
        <span className="vault-card-name">{vault.label}</span>
        <span className={`tag ${vault.status === "open" ? "ok" : ""}`}>{vault.status}</span>
      </div>
      <div className="vault-card-balance mono">…</div>
      <div className="vault-card-foot">
        <span>created {timestamp(vault.createdAt)}</span>
        <span>open &rarr;</span>
      </div>
    </a>
  );
}

export function VaultsPage({ vaults, health, loading, error, onRetry }: VaultsPageProps) {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Vaults</h1>
          <p className="lede">
            Each vault is a Stellar payment channel that lets an agent stream per-token payments to one
            provider, inside a budget that is fixed in the contract.
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn sm" onClick={onRetry}>Refresh</button>
        </div>
      </header>

      {error ? (
        <Notice kind="error" title="The gateway could not list vaults">
          {error}
        </Notice>
      ) : null}

      {loading && vaults.length === 0 ? <p className="muted">Reading vaults from the gateway…</p> : null}

      {!loading && vaults.length === 0 ? <EmptyState /> : null}

      {vaults.length > 0 ? (
        <div className="vault-cards stagger">
          {vaults.map((vault) => (
            <VaultCard key={vault.address} vault={vault} />
          ))}
        </div>
      ) : null}

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">What the contract enforces</h2>
          <span className="hint">{health ? `${health.network} · ${health.token.code}` : "Stellar"}</span>
        </div>
        <div className="grid-3 stagger">
          <div>
            <div className="section-label">1 · Session budget</div>
            <p className="card-sub">The deposit is the ceiling. No commitment above it can settle on chain.</p>
          </div>
          <div>
            <div className="section-label">2 · One payee</div>
            <p className="card-sub">The recipient is fixed when the channel is created. The agent cannot pay anyone else.</p>
          </div>
          <div>
            <div className="section-label">3 · Owner close</div>
            <p className="card-sub">The owner key can start a close and take the unspent balance back after the refund delay.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
