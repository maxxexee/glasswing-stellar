import { useState } from "react";

import type { DemoPreset } from "../api/types.js";
import { Notice } from "../ui/Notice.js";
import { LimitsPanel } from "../ui/LimitsPanel.js";
import { MeterPanel } from "../ui/MeterPanel.js";
import { ModeBanner } from "../ui/ModeBanner.js";
import { PresetPicker } from "../ui/PresetPicker.js";
import { ReceiptPanel } from "../ui/ReceiptPanel.js";
import { TracePanel } from "../ui/TracePanel.js";
import { useDemoInfo, useWalletLimits } from "../useGateway.js";
import { useTerminal } from "./useTerminal.js";

type ControlsProps = {
  presets: DemoPreset[];
  activeId: string;
  running: boolean;
  settled: boolean;
  onSelect: (id: string) => void;
  onRun: () => void;
  onWalk: () => void;
  onReset: () => void;
};

function TerminalHeader() {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow">Live terminal</div>
        <h1>Pay per token. Walk away any time.</h1>
        <p className="lede">
          Each token carries a new cumulative Stellar commitment. The gateway verifies it
          before the token is released, and the budget blocks any payment above the cap.
        </p>
      </div>
    </header>
  );
}

function TerminalControls(props: ControlsProps) {
  return (
    <>
      <PresetPicker
        presets={props.presets}
        selected={props.activeId}
        disabled={props.running}
        onSelect={props.onSelect}
      />
      <div className="preset-actions">
        <button
          type="button"
          className="btn primary"
          onClick={props.onRun}
          disabled={!props.activeId || props.running}
        >
          {props.running ? <><span className="spinner" aria-hidden="true" /> Streaming</> : "Run stream"}
        </button>
        {props.running ? (
          <button type="button" className="btn danger" onClick={props.onWalk}>
            Walk away mid-answer
          </button>
        ) : null}
        {props.settled ? (
          <button type="button" className="btn" onClick={props.onReset}>
            New run
          </button>
        ) : null}
      </div>
    </>
  );
}

function StreamCard({ output, running }: { output: string; running: boolean }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Stream</h2>
        <span className="hint">scripted demo output · one commitment per token</span>
      </div>
      <div className="terminal-output" aria-live="polite">
        {output || (
          <span className="terminal-placeholder">
            Press Run stream to watch tokens arrive. Try Walk away mid-answer, or pick the
            long answer to hit the budget cap.
          </span>
        )}
        {running ? <span className="terminal-cursor" aria-hidden="true" /> : null}
      </div>
    </section>
  );
}

function TerminalLayout({
  terminal,
  limits,
}: {
  terminal: ReturnType<typeof useTerminal>;
  limits: ReturnType<typeof useWalletLimits>;
}) {
  const running = terminal.phase === "streaming";
  return (
    <div className="terminal-layout">
      <div className="column">
        <StreamCard output={terminal.output} running={running} />
        {terminal.receipt ? <ReceiptPanel receipt={terminal.receipt} /> : null}
      </div>
      <div className="column">
        <MeterPanel meter={terminal.meter} phase={terminal.phase} />
        <LimitsPanel limits={limits.limits} error={limits.error} />
        <TracePanel trace={terminal.trace} />
      </div>
    </div>
  );
}

function useTerminalPage(onMutated: () => void) {
  const demo = useDemoInfo();
  const terminal = useTerminal();
  const limits = useWalletLimits(`${terminal.phase}:${terminal.receipt?.id ?? ""}`);
  const [selected, setSelected] = useState("explain");
  const presets = demo.info?.presets ?? [];
  const activeId = presets.some((preset) => preset.id === selected)
    ? selected
    : presets[0]?.id ?? "";
  const start = async () => {
    if (!activeId) return;
    await terminal.run(activeId);
    onMutated();
  };
  const walk = async () => {
    await terminal.walkAway();
    onMutated();
  };
  return {
    demo,
    terminal,
    limits,
    presets,
    activeId,
    setSelected,
    start,
    walk,
    running: terminal.phase === "streaming",
  };
}

export function TerminalPage({ onMutated }: { onMutated: () => void }) {
  const { demo, terminal, limits, presets, activeId, setSelected, start, walk, running } =
    useTerminalPage(onMutated);
  return (
    <div className="page">
      <TerminalHeader />
      {demo.error ? (
        <Notice kind="error" title="The terminal could not load the demo">{demo.error}</Notice>
      ) : null}
      {terminal.error ? (
        <Notice kind="error" title="The stream stopped">{terminal.error}</Notice>
      ) : null}
      {demo.info ? <ModeBanner info={demo.info} /> : null}
      {demo.info ? (
        <TerminalControls
          presets={presets}
          activeId={activeId}
          running={running}
          settled={terminal.phase === "settled"}
          onSelect={setSelected}
          onRun={() => void start()}
          onWalk={() => void walk()}
          onReset={terminal.reset}
        />
      ) : (
        <p className="muted">Loading presets from the gateway…</p>
      )}
      <TerminalLayout terminal={terminal} limits={limits} />
    </div>
  );
}
