import { useState } from "react";

import type { ChannelSummary, Health } from "./api/types.js";
import { ChannelPage } from "./pages/ChannelPage.js";
import { ChannelsPage } from "./pages/ChannelsPage.js";
import { ChatPage } from "./pages/ChatPage.js";
import { PaywallPage } from "./pages/PaywallPage.js";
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
  refreshNonce: number;
  onRetry: () => void;
};

function Page({ route, health, channels, loading, error, refreshNonce, onRetry }: PageProps) {
  if (route.name === "terminal") {
    return <TerminalPage onMutated={onRetry} refreshNonce={refreshNonce} />;
  }
  if (route.name === "paywall") {
    return <PaywallPage onMutated={onRetry} refreshNonce={refreshNonce} />;
  }
  if (route.name === "chat") {
    return <ChatPage onMutated={onRetry} />;
  }
  if (route.name === "channel") {
    return <ChannelPage address={route.address} onMutated={onRetry} refreshNonce={refreshNonce} />;
  }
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
      <span>Session budget: enforced by the contract. Wallet limit: enforced by the gateway.</span>
      <span>Glasswing · {network ?? "Stellar testnet"}</span>
    </footer>
  );
}

export default function App({ preview = false }: { preview?: boolean }) {
  const route = useRoute();
  const health = useHealth();
  const viewKey = route.name === "channel" ? `channel:${route.address}` : route.name;
  const fleet = useChannels(viewKey);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const reload = () => {
    setRefreshNonce((value) => value + 1);
    health.reload();
    fleet.reload();
  };

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="shell">
        <Sidebar
          channels={fleet.channels}
          loading={fleet.loading}
          active={route}
          network={health.health?.network}
        />

        <div className="workspace">
          <StatusBar
            preview={preview}
            health={health.health}
            healthError={health.error}
            onRetryHealth={health.reload}
            channelCount={fleet.loading ? null : fleet.channels.length}
            loading={fleet.loading}
            onRefresh={reload}
          />

          <main className="main" id="main" tabIndex={-1}>
            <div className="view-enter" key={viewKey}>
              <Page
                route={route}
                health={health.health}
                channels={fleet.channels}
                loading={fleet.loading}
                error={fleet.error}
                refreshNonce={refreshNonce}
                onRetry={reload}
              />
            </div>
          </main>

          <Footer network={health.health?.network} />
        </div>
      </div>
    </>
  );
}
