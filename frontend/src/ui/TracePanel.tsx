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

/** Contained payment ledger: request, proof milestones, and close. */
export function TracePanel({
  trace,
  empty = "No activity yet. Start a stream to see the payment request and signed payment proofs.",
}: {
  trace: TraceEntry[];
  empty?: string;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">Payment trace</h2>
          <span className="hint">Signed by the gateway. Scroll inside the ledger for older rows.</span>
        </div>
        <span className="tag">ledger</span>
      </div>
      {trace.length === 0 ? (
        <p className="muted trace-empty">{empty}</p>
      ) : (
        <div
          className="agent-trace trace-scroll"
          tabIndex={0}
          role="region"
          aria-label="Payment trace entries"
        >
          {trace.map((entry) => <TraceRow key={entry.id} entry={entry} />)}
        </div>
      )}
    </section>
  );
}
