import type { VaultSummary } from "./api/types.js";
import { shortAddress } from "./lib/format.js";

type SidebarProps = {
  vaults: VaultSummary[];
  loading: boolean;
};

function LogoMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M16 15C10 4 2 5 3 12C3.8 17 10 19 16 16Z" fill="rgba(11,56,232,0.10)" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M16 15C22 4 30 5 29 12C28.2 17 22 19 16 16Z" fill="rgba(11,56,232,0.10)" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M16 16C11 17 6 22 8.5 27C11 29.5 15 23 16 17Z" fill="rgba(11,56,232,0.10)" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M16 16C21 17 26 22 23.5 27C21 29.5 17 23 16 17Z" fill="rgba(11,56,232,0.10)" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M16 10V25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function Sidebar({ vaults, loading }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div>
        <div className="brand">
          <span className="brand-mark"><LogoMark /></span>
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
          {vaults.length === 0 ? (
            <p className="sidebar-note">No vaults yet. Open one to start a stream.</p>
          ) : (
            <div className="vault-nav">
              {vaults.map((vault) => (
                <a key={vault.address} className="vault-nav-item" href={`#/vault/${encodeURIComponent(vault.address)}`}>
                  <div>
                    <div className="vault-nav-name">{vault.label}</div>
                    <div className="vault-nav-addr mono">{shortAddress(vault.address)}</div>
                  </div>
                  <span className="status-dot" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}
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
