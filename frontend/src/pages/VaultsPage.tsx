import type { Health, VaultSummary } from "../api/types.js";
import { timestamp } from "../lib/format.js";
import { Notice } from "../ui/Notice.js";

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
      <div className="vault-card-foot">
        <span>created {timestamp(vault.createdAt)}</span>
        <span>open &rarr;</span>
      </div>
    </a>
  );
}

function VaultList({ vaults, loading }: { vaults: VaultSummary[]; loading: boolean }) {
  if (loading && vaults.length === 0) {
    return <p className="muted">Reading vaults from the gateway…</p>;
  }
  if (vaults.length === 0) return <EmptyState />;
  return (
    <div className="vault-cards stagger">
      {vaults.map((vault) => <VaultCard key={vault.address} vault={vault} />)}
    </div>
  );
}

function ContractRules({ health }: { health: Health | null }) {
  const label = health ? `${health.network} · ${health.token.code}` : "Stellar";
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">What the contract enforces</h2>
        <span className="hint">{label}</span>
      </div>
      <div className="grid-3 stagger">
        <div>
          <div className="section-label">1 · Session budget</div>
          <p className="card-sub">The deposit is the ceiling. No commitment above it can settle.</p>
        </div>
        <div>
          <div className="section-label">2 · One payee</div>
          <p className="card-sub">The recipient is fixed at deploy. The agent cannot pay anyone else.</p>
        </div>
        <div>
          <div className="section-label">3 · Owner close</div>
          <p className="card-sub">The owner starts a close and takes the unspent balance after the delay.</p>
        </div>
      </div>
    </section>
  );
}

export function VaultsPage({ vaults, health, loading, error, onRetry }: VaultsPageProps) {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Vaults</h1>
          <p className="lede">
            Each vault is a Stellar payment channel that lets an agent stream per-token payments
            to one provider, inside a budget that is fixed in the contract.
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn sm" onClick={onRetry}>Refresh</button>
        </div>
      </header>

      {error ? <Notice kind="error" title="The gateway could not list vaults">{error}</Notice> : null}
      <VaultList vaults={vaults} loading={loading} />
      <ContractRules health={health} />
    </div>
  );
}
