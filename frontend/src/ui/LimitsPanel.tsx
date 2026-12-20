import type { ReactNode } from "react";

import type { WalletLimits } from "../api/types.js";
import { amount, percent, shortAddress } from "../lib/format.js";
import { meterTone } from "./MeterPanel.js";

function windowLabel(windowMs: number): string {
  const hours = windowMs / 3_600_000;
  if (Number.isInteger(hours)) return `${hours}h`;
  return `${(hours / 24).toFixed(1)}d`;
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
        <small>USDC left in wallet limit</small>
      </div>
      <div className="meter-block">
        <div className="meter-label">
          <span>Rolling {windowLabel(limits.policy.windowMs)} spend</span>
          <span>{amount(spent)} / {amount(saved)} USDC</span>
        </div>
        <div className={meterTone(usedPct)}>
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
      <Rule label="Agent wallet">
        <code title={limits.wallet.address}>{shortAddress(limits.wallet.address)}</code>
      </Rule>
      <Rule label="Per-payment cap">
        {perPayment === null ? "not set" : `${amount(perPayment)} USDC`}
      </Rule>
      <Rule label="Pending holds">{amount(limits.spend.pendingUsdc)} USDC</Rule>
      <Rule label="Allowed network">{networks}</Rule>
      <Rule label="Allowed payee">
        <code title={limits.policy.allowedPayees.join(", ")}>{payeeLabel(limits.policy.allowedPayees)}</code>
      </Rule>
      <Rule label="Saved ledger rows">{limits.ledger.length}</Rule>
    </dl>
  );
}

export function LimitsPanel({ limits, error }: { limits: WalletLimits | null; error: string | null }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Agent wallet limits</h2>
        <span className="hint">x402 spend controls</span>
      </div>
      {limits ? (
        <>
          <LimitMeter limits={limits} />
          <LimitRules limits={limits} />
        </>
      ) : (
        <p className="hint">{error ?? "Reading the saved spending limit from the gateway..."}</p>
      )}
    </section>
  );
}
