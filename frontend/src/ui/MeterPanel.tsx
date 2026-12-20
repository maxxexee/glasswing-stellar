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

function tokenCount(meter: TerminalMeter | null): string {
  if (!meter) return "0";
  return meter.maxTokens > 0
    ? `${meter.tokensDelivered} / ${meter.maxTokens} cap`
    : String(meter.tokensDelivered);
}

export function MeterPanel({ meter, phase }: { meter: TerminalMeter | null; phase: TerminalPhase }) {
  const used = meter ? percent(meter.committedUsdc, meter.budgetUsdc) : 0;
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Live meter</h2>
        <span className="hint">{PHASE_LABEL[phase]}</span>
      </div>
      <div className="meter-big">
        <span>{meter ? amount(meter.committedUsdc) : "0"}</span>
        <small>USDC committed</small>
      </div>
      <div className="meter-block">
        <div className="meter-label">
          <span>Session budget</span>
          <span>
            {meter ? `${amount(meter.committedUsdc)} / ${amount(meter.budgetUsdc)} USDC` : "0 USDC"}
          </span>
        </div>
        <div className={meterTone(used)}>
          <span style={{ width: `${used}%` }} />
        </div>
      </div>
      <dl className="rules compact">
        <div><dt>Tokens delivered</dt><dd>{tokenCount(meter)}</dd></div>
        <div><dt>Price per token</dt><dd>{meter ? `${meter.pricePerTokenUsdc} USDC` : "-"}</dd></div>
        <div><dt>Left in budget</dt><dd>{meter ? `${amount(meter.leftUsdc)} USDC` : "-"}</dd></div>
        <div><dt>Commitments signed</dt><dd>{meter ? meter.tokensDelivered : 0}</dd></div>
      </dl>
    </section>
  );
}
