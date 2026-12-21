import type { Health } from "./api/types.js";

type StatusBarProps = {
  preview: boolean;
  health: Health | null;
  healthError: string | null;
  onRetryHealth: () => void;
  channelCount: number | null;
  loading: boolean;
  onRefresh: () => void;
};

function StatusChips({ health }: { health: Health }) {
  return (
    <>
      <span className="chip"><strong>Network</strong> {health.network}</span>
      <span className="chip"><strong>Asset</strong> {health.token.code}</span>
      <span className="chip"><strong>Price</strong> {health.pricePerTokenUsdc} USDC / token</span>
    </>
  );
}

export function StatusBar({
  preview,
  health,
  healthError,
  onRetryHealth,
  channelCount,
  loading,
  onRefresh,
}: StatusBarProps) {
  const countLabel =
    channelCount === null ? "Loading" : `${channelCount} channel${channelCount === 1 ? "" : "s"}`;
  return (
    <header className="statusbar">
      <div className="statusbar-left" aria-live="polite">
        {health && preview ? (
          <span className="chip preview" title="Local demo data. No gateway connection.">
            <span className="live-dot" aria-hidden="true" />
            Preview mode
          </span>
        ) : health ? (
          <span className="chip good">
            <span className="live-dot" aria-hidden="true" />
            Gateway ready
          </span>
        ) : (
          <button
            type="button"
            className="chip bad"
            onClick={onRetryHealth}
            title={healthError ?? "Check the gateway again"}
          >
            <span className="live-dot off" aria-hidden="true" />
            Gateway offline · Retry
          </button>
        )}
      </div>

      <div className="statusbar-center">
        {health ? <StatusChips health={health} /> : null}
        {!health ? <span className="chip">{healthError ?? "Connecting to the gateway..."}</span> : null}
      </div>

      <div className="statusbar-right">
        <span className="chip">{countLabel}</span>
        <button
          type="button"
          className="btn sm"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh channels and gateway status"
        >
          {loading ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Refreshing
            </>
          ) : (
            "Refresh"
          )}
        </button>
      </div>
    </header>
  );
}
