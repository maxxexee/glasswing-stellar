import type { ChannelSummary } from "./api/types.js";
import { shortAddress } from "./lib/format.js";
import type { Route } from "./router.js";
import { Logo } from "./ui/Logo.js";

type SidebarProps = {
  channels: ChannelSummary[];
  loading: boolean;
  active: Route;
};

function ChannelNav({ channels, active }: { channels: ChannelSummary[]; active: Route }) {
  if (channels.length === 0) {
    return <p className="sidebar-note">No channels yet. The demo channel appears after the gateway starts.</p>;
  }
  const activeAddress = active.name === "channel" ? active.address : null;
  return (
    <div className="channel-nav">
      {channels.map((channel) => (
        <a
          key={channel.address}
          className={`channel-nav-item${channel.address === activeAddress ? " active" : ""}`}
          href={`#/channel/${encodeURIComponent(channel.address)}`}
        >
          <div className="channel-nav-body">
            <div className="channel-nav-name">{channel.label}</div>
            <div className="channel-nav-addr mono">{shortAddress(channel.address)}</div>
          </div>
          <span className={`status-dot${channel.status === "open" ? "" : " frozen"}`} aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}

export function Sidebar({ channels, loading, active }: SidebarProps) {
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
          <a className={`nav-item${active.name === "channels" ? " active" : ""}`} href="#/">
            <span>Channels</span>
            {!loading ? <span className="nav-tag">{channels.length}</span> : null}
          </a>
          <a className={`nav-item${active.name === "terminal" ? " active" : ""}`} href="#/terminal">
            <span>Live terminal</span>
            <span className="nav-tag">try</span>
          </a>
        </nav>

        <div className="sidebar-block">
          <div className="sidebar-label">Open channels</div>
          <ChannelNav channels={channels} active={active} />
        </div>
      </div>

      <div className="sidebar-foot">
        <p className="sidebar-note">
          <strong>No wallet needed</strong> to run the terminal demo. Close is simulated until
          the channel contract is deployed.
        </p>
      </div>
    </aside>
  );
}
