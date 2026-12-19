import { StreamPage } from "./pages/StreamPage.js";
import { VaultsPage } from "./pages/VaultsPage.js";
import { useRoute } from "./router.js";
import { Sidebar } from "./Sidebar.js";
import { StatusBar } from "./StatusBar.js";
import { useHealth, useVaults } from "./useGateway.js";

export default function App() {
  const route = useRoute();
  const health = useHealth();
  const viewKey = route.name === "vault" ? `vault:${route.address}` : "vaults";
  const fleet = useVaults(viewKey);

  const reload = () => {
    health.reload();
    fleet.reload();
  };

  return (
    <div className="shell">
      <Sidebar vaults={fleet.vaults} loading={fleet.loading} />

      <div className="workspace">
        <StatusBar
          health={health.health}
          healthError={health.error}
          onRetryHealth={health.reload}
          vaultCount={fleet.loading ? null : fleet.vaults.length}
        />

        <main className="main">
          <div className="view-enter" key={viewKey}>
            {route.name === "vault" ? (
              <StreamPage address={route.address} onMutated={reload} />
            ) : (
              <VaultsPage
                vaults={fleet.vaults}
                health={health.health}
                loading={fleet.loading}
                error={fleet.error}
                onRetry={reload}
              />
            )}
          </div>
        </main>

        <footer className="footer">
          <span>The budget is enforced by the channel contract, not by this page.</span>
          <span>Glasswing · {health.health?.network ?? "Stellar testnet"} · MPP</span>
        </footer>
      </div>
    </div>
  );
}
