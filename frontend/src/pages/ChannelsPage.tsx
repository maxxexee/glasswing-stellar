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
      <div className="empty-icon" aria-hidden="true">+</div>
      <h2>No channels yet</h2>
      <p className="lede">
        A channel pays one provider for fixed price items and metered streams from a fixed
        budget in USDC. When a channel opens, it appears here.
      </p>
      <div className="page-head-actions">
        <a className="btn primary" href="#/terminal">Try the live demo</a>
      </div>
    </div>
  );
}

function TerminalCallout({ channelHref }: { channelHref: string | null }) {
  return (
    <section className="hero">
      <div>
        <div className="eyebrow">Try it now · no wallet needed</div>
        <h2>Pay once for an item, or stream an answer unit by unit.</h2>
        <p className="lede">
          Start with the base x402 loop: a 402 price, a signed proof, and one delivered item.
          Then stream an answer and pay per token or per second, capped by the session budget.
        </p>
      </div>
      <div className="hero-actions">
        <a className="btn primary" href="#/paywall">Pay once</a>
        <a className="btn" href="#/terminal">Try the live stream</a>
        {channelHref ? <a className="btn" href={channelHref}>View demo channel</a> : null}
      </div>
    </section>
  );
}

function ChannelCard({ channel }: { channel: ChannelSummary }) {
  return (
    <a className="channel-card" href={`#/channel/${encodeURIComponent(channel.address)}`}>
      <div className="channel-card-main">
        <span className="channel-card-name">{channel.label}</span>
        <span className={`tag ${channel.status === "open" ? "ok" : ""}`}>{channel.status}</span>
      </div>
      <div className="channel-card-cell">
        <span className="channel-card-label">Pays</span>
        <span className="mono channel-card-value">{shortAddress(channel.merchant)}</span>
      </div>
      <div className="channel-card-cell">
        <span className="channel-card-label">Opened</span>
        <span className="channel-card-value">{timestamp(channel.createdAt)}</span>
      </div>
      <span className="channel-card-cta">View channel &rarr;</span>
    </a>
  );
}

function ChannelList({ channels, loading }: { channels: ChannelSummary[]; loading: boolean }) {
  if (loading && channels.length === 0) {
    return (
      <div className="channel-cards" role="status" aria-label="Loading channels">
        <span className="sr-only">Loading channels...</span>
        <div className="skeleton skeleton-row" aria-hidden="true" />
        <div className="skeleton skeleton-row" aria-hidden="true" />
      </div>
    );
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
        <h2 className="card-title">What the contract enforces</h2>
        <span className="hint">{label}</span>
      </div>
      <div className="grid-3 stagger">
        <div>
          <div className="section-label">1 · Session budget</div>
          <p className="card-sub">
            The budget is fixed when the channel opens. The contract rejects any payment
            above it, even with a valid signature.
          </p>
        </div>
        <div>
          <div className="section-label">2 · One provider</div>
          <p className="card-sub">
            The provider address is fixed when the channel opens. Payments can go to that
            address only.
          </p>
        </div>
        <div>
          <div className="section-label">3 · Close and refund</div>
          <p className="card-sub">
            The provider settles with the latest payment proof. The owner can close the
            channel and get the rest back after the delay.
          </p>
        </div>
        <div>
          <div className="section-label">4 · Policy and fee</div>
          <p className="card-sub">
            {health?.fee.hosted
              ? `${health.fee.bps} bps accrues in the contract and sweeps at ` +
                `${health.fee.sweepMinUsdc} USDC. Below that it is waived on close.`
              : "Self-hosted profile: 0 bps operator fee."}
            {" "}Policy caps, session expiry, and recovery are fixed at channel creation.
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
          <div className="eyebrow">{health ? `Stellar ${health.network}` : "Stellar"}</div>
          <h1>Channels</h1>
          <p className="lede">
            Each channel pays one provider for fixed price items and metered streams from a
            fixed budget. The Stellar contract enforces the budget and the provider address.
          </p>
        </div>
      </header>

      {error ? (
        <Notice kind="error" title="Could not load channels">
          {error}
          <div className="notice-actions">
            <button type="button" className="btn sm" onClick={onRetry}>Try again</button>
          </div>
        </Notice>
      ) : null}
      <TerminalCallout channelHref={channelHref} />
      <ChannelList channels={channels} loading={loading} />
      <ContractRules health={health} />
    </div>
  );
}
