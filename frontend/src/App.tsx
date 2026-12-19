import type { ChannelSummary, Health } from "./api/types.js";
import { ChannelPage } from "./pages/ChannelPage.js";
import { ChannelsPage } from "./pages/ChannelsPage.js";
import { TerminalPage } from "./pages/TerminalPage.js";
import { useRoute, type Route } from "./router.js";
import { Sidebar } from "./Sidebar.js";
import { StatusBar } from "./StatusBar.js";
import { useChannels, useHealth } from "./useGateway.js";

type PageProps = {
  route: Route;
  health: Health | null;
  channels: ChannelSummary[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

function Page({ route, health, channels, loading, error, onRetry }: PageProps) {
  if (route.name === "terminal") return <TerminalPage onMutated={onRetry} />;
  if (route.name === "channel") return <ChannelPage address={route.address} onMutated={onRetry} />;
  return (
    <ChannelsPage
      channels={channels}
      health={health}
      loading={loading}
      error={error}
      onRetry={onRetry}
    />
  );
}

function Footer({ network }: { network: string | undefined }) {
  return (
    <footer className="footer">
      <span>The budget rule lives in the Soroban channel contract, not in this page.</span>
      <span>Glasswing · {network ?? "Stellar testnet"} · MPP</span>
    </footer>
  );
}

export default function App() {
  const route = useRoute();
  const health = useHealth();
  const viewKey = route.name === "channel" ? `channel:${route.address}` : route.name;
  const fleet = useChannels(viewKey);

  const reload = () => {
    health.reload();
    fleet.reload();
  };

  return (
    <div className="shell">
      <Sidebar channels={fleet.channels} loading={fleet.loading} active={route} />

      <div className="workspace">
        <StatusBar
          health={health.health}
          healthError={health.error}
          onRetryHealth={health.reload}
          channelCount={fleet.loading ? null : fleet.channels.length}
        />

        <main className="main">
          <div className="view-enter" key={viewKey}>
            <Page
              route={route}
              health={health.health}
              channels={fleet.channels}
              loading={fleet.loading}
              error={fleet.error}
              onRetry={reload}
            />
          </div>
        </main>

        <Footer network={health.health?.network} />
      </div>
    </div>
  );
}
