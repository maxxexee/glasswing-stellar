import type { VaultSummary } from "./api/types.js";
import { shortAddress } from "./lib/format.js";
import { Logo } from "./ui/Logo.js";

type SidebarProps = {
  vaults: VaultSummary[];
  loading: boolean;
};

function VaultNav({ vaults }: { vaults: VaultSummary[] }) {
  if (vaults.length === 0) {
    return <p className="sidebar-note">No vaults yet. Open one to start a stream.</p>;
  }
  return (
    <div className="vault-nav">
      {vaults.map((vault) => (
        <a
          key={vault.address}
          className="vault-nav-item"
          href={`#/vault/${encodeURIComponent(vault.address)}`}
        >
          <div>
            <div className="vault-nav-name">{vault.label}</div>
            <div className="vault-nav-addr mono">{shortAddress(vault.address)}</div>
          </div>
          <span className="status-dot" aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}

export function Sidebar({ vaults, loading }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div>
        <div className="brand">
          <span className="brand-mark"><Logo /></span>
          <div>
            <div className="brand-name">Glasswing</div>
            <div className="brand-sub">Stellar testnet</div>
          </div>
        </div>

        <nav className="nav" aria-label="Main">
          <a className="nav-item" href="#/">
            <span>Vaults</span>
            {!loading ? <span className="nav-tag">{vaults.length}</span> : null}
          </a>
          <a className="nav-item" href="#/vault/demo">
            <span>Demo vault</span>
            <span className="nav-tag">try</span>
          </a>
        </nav>

        <div className="sidebar-block">
          <div className="sidebar-label">Your vaults</div>
          <VaultNav vaults={vaults} />
        </div>
      </div>

      <div className="sidebar-foot">
        <p className="sidebar-note">
          <strong>No wallet needed</strong> to read or try the demo vault.
        </p>
      </div>
    </aside>
  );
}
