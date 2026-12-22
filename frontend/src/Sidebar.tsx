import type { ChannelSummary } from "./api/types.js";
import { shortAddress } from "./lib/format.js";
import type { Route } from "./router.js";
import { Logo } from "./ui/Logo.js";

type SidebarProps = {
  channels: ChannelSummary[];
  loading: boolean;
  active: Route;
  network?: string;
};

function NavIcon({ kind }: { kind: "channels" | "terminal" | "paywall" | "chat" }) {
  if (kind === "chat") {
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M2.5 3.5h11a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2v-2H2.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
        <path d="M5 6.5h6M5 8.8h4" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "paywall") {
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="11" rx="2" />
        <circle cx="5.4" cy="6" r="1.1" />
        <path d="M2.8 11.4 6 8.6l2.2 2 1.8-1.6 3.2 2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === "channels") {
    return (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="2" y="2" width="5" height="5" rx="1.2" />
        <rect x="9" y="2" width="5" height="5" rx="1.2" />
        <rect x="2" y="9" width="5" height="5" rx="1.2" />
        <rect x="9" y="9" width="5" height="5" rx="1.2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M5 6.2 7.2 8 5 9.8M8.6 10h2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChannelNav({
  channels,
  loading,
  active,
}: {
  channels: ChannelSummary[];
  loading: boolean;
  active: Route;
}) {
  if (loading && channels.length === 0) {
    return <p className="sidebar-note">Loading channels...</p>;
  }
  if (channels.length === 0) {
    return <p className="sidebar-note">No channels yet. The demo channel appears after the gateway starts.</p>;
  }
  const activeAddress = active.name === "channel" ? active.address : null;
  return (
    <nav className="channel-nav" aria-label="Open channels">
      {channels.map((channel) => (
        <a
          key={channel.address}
          className={`channel-nav-item${channel.address === activeAddress ? " active" : ""}`}
          href={`#/channel/${encodeURIComponent(channel.address)}`}
          aria-current={channel.address === activeAddress ? "page" : undefined}
          title={`${channel.label} (${channel.status})`}
        >
          <div className="channel-nav-body">
            <div className="channel-nav-name">{channel.label}</div>
            <div className="channel-nav-addr mono">{shortAddress(channel.address)}</div>
          </div>
          <span className={`status-dot${channel.status === "open" ? "" : " frozen"}`} aria-hidden="true" />
          <span className="sr-only">{channel.status}</span>
        </a>
      ))}
    </nav>
  );
}

export function Sidebar({ channels, loading, active, network }: SidebarProps) {
  const onChannels = active.name === "channels";
  const onTerminal = active.name === "terminal";
  const onPaywall = active.name === "paywall";
  const onChat = active.name === "chat";
  return (
    <aside className="sidebar">
      <div>
        <a className="brand" href="#/" aria-label="Glasswing home">
          <span className="brand-mark"><Logo /></span>
          <div>
            <div className="brand-name">Glasswing</div>
            <div className="brand-sub">{network ? `Stellar ${network}` : "Stellar"}</div>
          </div>
        </a>

        <nav className="nav" aria-label="Main">
          <a
            className={`nav-item${onChannels ? " active" : ""}`}
            href="#/"
            aria-current={onChannels ? "page" : undefined}
          >
            <span><NavIcon kind="channels" />Channels</span>
            {!loading ? <span className="nav-tag">{channels.length}</span> : null}
          </a>
          <a
            className={`nav-item${onPaywall ? " active" : ""}`}
            href="#/paywall"
            aria-current={onPaywall ? "page" : undefined}
          >
            <span><NavIcon kind="paywall" />Pay once</span>
            <span className="nav-tag">fixed</span>
          </a>
          <a
            className={`nav-item${onTerminal ? " active" : ""}`}
            href="#/terminal"
            aria-current={onTerminal ? "page" : undefined}
          >
            <span><NavIcon kind="terminal" />Try a stream</span>
            <span className="nav-tag">demo</span>
          </a>
          <a
            className={`nav-item${onChat ? " active" : ""}`}
            href="#/chat"
            aria-current={onChat ? "page" : undefined}
          >
            <span><NavIcon kind="chat" />Merchant chat</span>
            <span className="nav-tag">new</span>
          </a>
        </nav>

        <div className="sidebar-block">
          <div className="sidebar-label">Open channels</div>
          <ChannelNav channels={channels} loading={loading} active={active} />
        </div>
      </div>

      <div className="sidebar-foot">
        <p className="sidebar-note">
          <strong>No wallet needed</strong> to try a stream. The gateway signs each payment
          proof.
        </p>
      </div>
    </aside>
  );
}
