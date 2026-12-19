import type { Health } from "./api/types.js";

type StatusBarProps = {
  health: Health | null;
  healthError: string | null;
  onRetryHealth: () => void;
  channelCount: number | null;
};

function StatusChips({ health }: { health: Health }) {
  return (
    <>
      <span className="chip"><strong>network</strong> {health.network}</span>
      <span className="chip"><strong>asset</strong> {health.token.code}</span>
      <span className="chip"><strong>price</strong> {health.pricePerTokenUsdc} USDC / token</span>
    </>
  );
}

export function StatusBar({ health, healthError, onRetryHealth, channelCount }: StatusBarProps) {
  return (
    <header className="statusbar">
      <div className="statusbar-left">
        <span className="chip">
          <span className={`live-dot ${health ? "" : "off"}`} aria-hidden="true" />
          <strong>{health ? "Gateway ready" : "Gateway offline"}</strong>
        </span>
      </div>

      <div className="statusbar-center">
        {health ? <StatusChips health={health} /> : null}
        {!health ? <span className="chip">{healthError ?? "Loading the gateway…"}</span> : null}
      </div>

      <div className="statusbar-right">
        <button type="button" className="chip chip-button" onClick={onRetryHealth}>
          {channelCount === null ? "refreshing" : `${channelCount} channel${channelCount === 1 ? "" : "s"}`}
        </button>
      </div>
    </header>
  );
}
