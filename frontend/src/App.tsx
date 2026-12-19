import { useCallback, useEffect, useState } from "react";

import { api } from "./api/client.js";
import type { Health, VaultSummary } from "./api/types.js";
import { StreamPage } from "./pages/StreamPage.js";
import { VaultsPage } from "./pages/VaultsPage.js";
import { useRoute } from "./router.js";
import { Sidebar } from "./Sidebar.js";
import { StatusBar } from "./StatusBar.js";

export default function App() {
  const route = useRoute();
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [vaults, setVaults] = useState<VaultSummary[]>([]);
  const [fleetLoading, setFleetLoading] = useState(true);
  const [fleetError, setFleetError] = useState<string | null>(null);

  const loadHealth = useCallback(() => {
    api
      .health()
      .then((next) => {
        setHealth(next);
        setHealthError(null);
      })
      .catch((error: unknown) => {
        setHealth(null);
        setHealthError(error instanceof Error ? error.message : String(error));
      });
  }, []);

  const loadVaults = useCallback(() => {
    setFleetLoading(true);
    api
      .vaults()
      .then((next) => {
        setVaults(next.vaults);
        setFleetError(null);
      })
      .catch((error: unknown) => {
        setVaults([]);
        setFleetError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => setFleetLoading(false));
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  const viewKey = route.name === "vault" ? `vault:${route.address}` : "vaults";
  useEffect(() => {
    loadVaults();
  }, [loadVaults, viewKey]);

  const reload = useCallback(() => {
    loadHealth();
    loadVaults();
  }, [loadHealth, loadVaults]);

  return (
    <div className="shell">
      <Sidebar vaults={vaults} loading={fleetLoading} />

      <div className="workspace">
        <StatusBar
          health={health}
          healthError={healthError}
          onRetryHealth={loadHealth}
          vaultCount={fleetLoading ? null : vaults.length}
        />

        <main className="main">
          <div className="view-enter" key={viewKey}>
            {route.name === "vault" ? (
              <StreamPage address={route.address} onMutated={reload} />
            ) : (
              <VaultsPage
                vaults={vaults}
                health={health}
                loading={fleetLoading}
                error={fleetError}
                onRetry={reload}
              />
            )}
          </div>
        </main>

        <footer className="footer">
          <span>The budget is enforced by the channel contract, not by this page.</span>
          <span>Glasswing · {health?.network ?? "Stellar testnet"} · MPP</span>
        </footer>
      </div>
    </div>
  );
}
