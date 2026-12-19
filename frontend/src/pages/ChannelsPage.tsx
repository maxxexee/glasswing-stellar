import type { ChannelSummary, Health } from "../api/types.js";
import { shortAddress, timestamp } from "../lib/format.js";
import { Notice } from "../ui/Notice.js";

type ChannelsPageProps = {
  channels: ChannelSummary[];
  health: Health | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

function EmptyState() {
  return (
    <div className="empty-state">
      <div className="empty-icon">+</div>
      <h2>No channels yet</h2>
      <p className="lede">
        A channel is a Soroban contract with one payee and a session budget in USDC.
        When a channel is open, a stream appears here.
      </p>
      <div className="page-head-actions">
        <a className="btn primary" href="#/terminal">Open the live terminal</a>
      </div>
    </div>
  );
}

function TerminalCallout({ channelHref }: { channelHref: string | null }) {
  return (
    <section className="hero">
      <div>
        <div className="eyebrow">Try it now · no wallet needed</div>
        <h2>Watch an answer pay for itself, token by token.</h2>
        <p className="lede">
          The terminal signs a real Stellar commitment for every token, stops at the session
          budget, and closes with the latest commitment when you walk away mid-answer.
        </p>
      </div>
      <div className="hero-actions">
        <a className="btn primary" href="#/terminal">Run the live terminal</a>
        {channelHref ? <a className="btn" href={channelHref}>Inspect the demo channel</a> : null}
      </div>
    </section>
  );
}

function ChannelCard({ channel }: { channel: ChannelSummary }) {
  return (
    <a className="channel-card" href={`#/channel/${encodeURIComponent(channel.address)}`}>
      <div className="channel-card-head">
        <span className="channel-card-name">{channel.label}</span>
        <span className={`tag ${channel.status === "open" ? "ok" : ""}`}>{channel.status}</span>
      </div>
      <div className="channel-meta">
        <span className="mono">payee {shortAddress(channel.merchant)}</span>
      </div>
      <div className="channel-card-foot">
        <span>opened {timestamp(channel.createdAt)}</span>
        <span>open channel &rarr;</span>
      </div>
    </a>
  );
}

function ChannelList({ channels, loading }: { channels: ChannelSummary[]; loading: boolean }) {
  if (loading && channels.length === 0) {
    return <p className="muted">Reading channels from the gateway…</p>;
  }
  if (channels.length === 0) return <EmptyState />;
  return (
    <div className="channel-cards stagger">
      {channels.map((channel) => <ChannelCard key={channel.address} channel={channel} />)}
    </div>
  );
}

function ContractRules({ health }: { health: Health | null }) {
  const label = health ? `${health.network} · ${health.token.code}` : "Stellar";
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">What the channel contract enforces</h2>
        <span className="hint">{label}</span>
      </div>
      <div className="grid-3 stagger">
        <div>
          <div className="section-label">1 · Session budget</div>
          <p className="card-sub">
            The budget is fixed at open. Settle and close reject any commitment above it,
            even with a valid signature.
          </p>
        </div>
        <div>
          <div className="section-label">2 · One payee</div>
          <p className="card-sub">
            The recipient is fixed at open. The agent commitment key can pay that address
            and no other.
          </p>
        </div>
        <div>
          <div className="section-label">3 · Close and refund</div>
          <p className="card-sub">
            The payee settles with the latest commitment. The owner can start a close and
            reclaim the rest after the delay.
          </p>
        </div>
      </div>
    </section>
  );
}

export function ChannelsPage({ channels, health, loading, error, onRetry }: ChannelsPageProps) {
  const first = channels[0];
  const channelHref = first ? `#/channel/${encodeURIComponent(first.address)}` : null;
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Stellar · Soroban · MPP</div>
          <h1>Channels</h1>
          <p className="lede">
            Each channel lets an agent stream per-token payments to one inference provider,
            inside a session budget written into a Soroban contract.
          </p>
        </div>
        <div className="page-head-actions">
          <a className="btn primary" href="#/terminal">Open the live terminal</a>
          <button type="button" className="btn sm" onClick={onRetry}>Refresh</button>
        </div>
      </header>

      {error ? <Notice kind="error" title="The gateway could not list channels">{error}</Notice> : null}
      <TerminalCallout channelHref={channelHref} />
      <ChannelList channels={channels} loading={loading} />
      <ContractRules health={health} />
    </div>
  );
}
