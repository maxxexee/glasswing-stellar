import type { TraceEntry, TraceTone } from "../pages/terminalState.js";

const TONE_CLASS: Record<TraceTone, string> = {
  info: "",
  ok: " ok",
  warn: " warn",
  bad: " bad",
};

function TraceRow({ entry }: { entry: TraceEntry }) {
  return (
    <div className={`trace-line${TONE_CLASS[entry.tone]}`}>
      <span className="trace-mark">{entry.mark}</span>
      <div className="trace-body">
        <div className="trace-title">{entry.title}</div>
        <div className="trace-text">{entry.detail}</div>
      </div>
    </div>
  );
}

/** Compact protocol trace: challenge, periodic commitment milestones, and the close. */
export function TracePanel({ trace }: { trace: TraceEntry[] }) {
  if (trace.length === 0) {
    return (
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Protocol trace</h2>
          <span className="hint">what the gateway signed</span>
        </div>
        <p className="muted">
          No events yet. Run a stream to see the 402 challenge and the signed commitments.
        </p>
      </section>
    );
  }
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Protocol trace</h2>
        <span className="hint">what the gateway signed</span>
      </div>
      <div className="agent-trace trace-scroll">
        {trace.map((entry) => <TraceRow key={entry.id} entry={entry} />)}
      </div>
    </section>
  );
}
