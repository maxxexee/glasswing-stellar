import type { ReactNode } from "react";

import type { WalletLimits } from "../api/types.js";
import { amount, percent, shortAddress } from "../lib/format.js";
import { meterTone } from "./MeterPanel.js";

function windowLabel(windowMs: number): string {
  const hours = windowMs / 3_600_000;
  if (Number.isInteger(hours)) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  return `${(hours / 24).toFixed(1)} days`;
}

function Rule({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function LimitMeter({ limits }: { limits: WalletLimits }) {
  const saved = limits.policy.savedLimitUsdc;
  const spent = limits.spend.spentInWindowUsdc;
  const usedPct = percent(spent, saved);
  return (
    <>
      <div className="meter-big">
        <span>{amount(limits.spend.remainingUsdc)}</span>
        <small>USDC left for more runs</small>
      </div>
      <div className="meter-block">
        <div className="meter-label">
          <span>Spent in last {windowLabel(limits.policy.windowMs)}</span>
          <span>{amount(spent)} / {amount(saved)} USDC</span>
        </div>
        <div
          className={meterTone(usedPct)}
          role="progressbar"
          aria-label="Wallet limit used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(usedPct)}
        >
          <span style={{ width: `${usedPct}%` }} />
        </div>
      </div>
    </>
  );
}

function payeeLabel(payees: string[]): string {
  return payees.length === 0 ? "any" : payees.map((payee) => shortAddress(payee)).join(", ");
}

function LimitRules({ limits }: { limits: WalletLimits }) {
  const perPayment = limits.policy.maxAmountPerPaymentUsdc;
  const networks = limits.policy.allowedNetworks.join(", ") || "any";
  return (
    <dl className="rules compact">
      {limits.identity ? (
        <Rule label="Signed wallet">
          <code title={limits.identity.address}>{shortAddress(limits.identity.address)}</code>
        </Rule>
      ) : null}
      <Rule label="Demo wallet">
        <code title={limits.wallet.address}>{shortAddress(limits.wallet.address)}</code>
      </Rule>
      <Rule label="Max per run">
        {perPayment === null ? "not set" : `${amount(perPayment)} USDC`}
      </Rule>
      <Rule label="Held for active runs">{amount(limits.spend.pendingUsdc)} USDC</Rule>
      <Rule label="Network allowed">{networks}</Rule>
      <Rule label="Payee allowed">
        <code title={limits.policy.allowedPayees.join(", ")}>{payeeLabel(limits.policy.allowedPayees)}</code>
      </Rule>
      <Rule label="Saved payments">{limits.ledger.length}</Rule>
    </dl>
  );
}

export function LimitsPanel({
  limits,
  error,
  onRetry,
}: {
  limits: WalletLimits | null;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Wallet spending limits</h2>
        <span className="hint">saved by the gateway</span>
      </div>
      {limits ? (
        <>
          <LimitMeter limits={limits} />
          <LimitRules limits={limits} />
        </>
      ) : error ? (
        <>
          <p className="hint">{error}</p>
          <div className="notice-actions">
            <button type="button" className="btn sm" onClick={onRetry}>Try again</button>
          </div>
        </>
      ) : (
        <div role="status" aria-label="Loading wallet limits">
          <div className="skeleton skeleton-line" aria-hidden="true" />
          <div className="skeleton skeleton-line short" aria-hidden="true" />
        </div>
      )}
    </section>
  );
}
