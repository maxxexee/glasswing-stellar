import type { Health } from "./api/types.js";

type StatusBarProps = {
  health: Health | null;
  healthError: string | null;
  onRetryHealth: () => void;
  vaultCount: number | null;
};

export function StatusBar({ health, healthError, onRetryHealth, vaultCount }: StatusBarProps) {
  return (
    <header className="statusbar">
      <div className="statusbar-left">
        <span className="chip">
          <span className={`live-dot ${health ? "" : "off"}`} aria-hidden="true" />
          <strong>{health ? "Gateway ready" : "Gateway offline"}</strong>
        </span>
      </div>

      <div className="statusbar-center">
        {health ? (
          <>
            <span className="chip">
              <strong>network</strong> {health.network}
            </span>
            <span className="chip">
              <strong>asset</strong> {health.token.code}
            </span>
            <span className="chip">
              <strong>price</strong> {health.pricePerTokenUsdc} USDC / token
            </span>
          </>
        ) : (
          <span className="chip">{healthError ?? "Loading the gateway…"}</span>
        )}
      </div>

      <div className="statusbar-right">
        <button type="button" className="chip chip-button" onClick={onRetryHealth}>
          {vaultCount === null ? "refreshing" : `${vaultCount} vault${vaultCount === 1 ? "" : "s"}`}
        </button>
      </div>
    </header>
  );
}
