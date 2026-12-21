import type { BillingMode } from "../api/types.js";
import { amount, percent } from "../lib/format.js";
import type { TerminalMeter, TerminalPhase } from "../pages/terminalState.js";

const PHASE_LABEL: Record<TerminalPhase, string> = {
  idle: "waiting for a run",
  streaming: "streaming",
  settled: "closed",
};

export function meterTone(used: number): string {
  if (used >= 100) return "meter full";
  if (used >= 80) return "meter warn";
  return "meter";
}

function unitCount(meter: TerminalMeter | null, billingMode: BillingMode): string {
  const unit = billingMode === "second" ? "seconds" : "tokens";
  if (!meter) return "0";
  return meter.maxUnits > 0
    ? `${meter.unitsDelivered} / ${meter.maxUnits} ${unit} limit`
    : String(meter.unitsDelivered);
}

export function MeterPanel({
  meter,
  phase,
  billingMode,
}: {
  meter: TerminalMeter | null;
  phase: TerminalPhase;
  billingMode: BillingMode;
}) {
  const used = meter ? percent(meter.committedUsdc, meter.budgetUsdc) : 0;
  const mode = meter?.billingMode ?? billingMode;
  const unit = mode === "second" ? "second" : "token";
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Live meter</h2>
        <span className="hint">{PHASE_LABEL[phase]}</span>
      </div>
      <div className="meter-big">
        <span>{meter ? amount(meter.committedUsdc) : "0"}</span>
        <small>USDC owed so far</small>
      </div>
      <div className="meter-block">
        <div className="meter-label">
          <span>Session budget</span>
          <span>
            {meter ? `${amount(meter.committedUsdc)} / ${amount(meter.budgetUsdc)} USDC` : "0 USDC"}
          </span>
        </div>
        <div
          className={meterTone(used)}
          role="progressbar"
          aria-label="Session budget used"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(used)}
        >
          <span style={{ width: `${used}%` }} />
        </div>
      </div>
      <dl className="rules compact">
        <div>
          <dt>{mode === "second" ? "Seconds received" : "Tokens received"}</dt>
          <dd>{unitCount(meter, mode)}</dd>
        </div>
        <div>
          <dt>Price per {unit}</dt>
          <dd>{meter ? `${meter.pricePerUnitUsdc} USDC` : "-"}</dd>
        </div>
        <div><dt>Left in budget</dt><dd>{meter ? `${amount(meter.leftUsdc)} USDC` : "-"}</dd></div>
        <div><dt>Payment proofs signed</dt><dd>{meter ? meter.unitsDelivered : 0}</dd></div>
      </dl>
    </section>
  );
}
