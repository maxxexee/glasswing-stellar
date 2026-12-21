import { useEffect, useRef, useState } from "react";

import type { BillingMode, DemoInfo, DemoPreset } from "../api/types.js";
import { GuidedTour } from "../ui/GuidedTour.js";
import { Notice } from "../ui/Notice.js";
import { LimitsPanel } from "../ui/LimitsPanel.js";
import { MeterPanel } from "../ui/MeterPanel.js";
import { ModeBanner } from "../ui/ModeBanner.js";
import { PresetPicker } from "../ui/PresetPicker.js";
import { ReceiptPanel, ReceiptPlaceholder } from "../ui/ReceiptPanel.js";
import { TracePanel } from "../ui/TracePanel.js";
import { TERMINAL_TOUR } from "../ui/terminalTour.js";
import { useDemoInfo, useWalletLimits } from "../useGateway.js";
import { useTerminal } from "./useTerminal.js";

const GUIDE_KEY = "glasswing.guide.dismissed";

function guideIsHidden(): boolean {
  try {
    return window.localStorage.getItem(GUIDE_KEY) === "1";
  } catch {
    return false;
  }
}

function hideGuide(): void {
  try {
    window.localStorage.setItem(GUIDE_KEY, "1");
  } catch {
    // Some file pages block storage. The guide simply opens again on reload.
  }
}

type ControlsProps = {
  presets: DemoPreset[];
  activeId: string;
  billingMode: BillingMode;
  modeHint: string;
  running: boolean;
  settled: boolean;
  onSelect: (id: string) => void;
  onModeChange: (mode: BillingMode) => void;
  onRun: () => void;
  onWalk: () => void;
  onReset: () => void;
};

function TerminalHeader({
  showGuide,
  onOpenGuide,
}: {
  showGuide: boolean;
  onOpenGuide: () => void;
}) {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow">Live demo</div>
        <h1>Pay per token or second. Walk away any time.</h1>
        <p className="lede">
          Pick a meter. Each token or second adds a signed payment proof. The gateway verifies
          each proof before it releases the next unit, and the stream stops at the session budget.
        </p>
      </div>
      {!showGuide ? (
        <div className="page-head-actions">
          <button type="button" className="btn sm" onClick={onOpenGuide}>How it works</button>
        </div>
      ) : null}
    </header>
  );
}

function TerminalControls(props: ControlsProps) {
  return (
    <>
      <div className="mode-row">
        <div className="mode-switch" role="group" aria-label="Billing mode" data-tour="mode">
          <button
            type="button"
            className={`mode-option${props.billingMode === "token" ? " active" : ""}`}
            aria-pressed={props.billingMode === "token"}
            disabled={props.running}
            onClick={() => props.onModeChange("token")}
          >
            Per token
          </button>
          <button
            type="button"
            className={`mode-option${props.billingMode === "second" ? " active" : ""}`}
            aria-pressed={props.billingMode === "second"}
            disabled={props.running}
            onClick={() => props.onModeChange("second")}
          >
            Per second
          </button>
        </div>
        <span className="hint">{props.modeHint}</span>
      </div>
      <PresetPicker
        presets={props.presets}
        selected={props.activeId}
        disabled={props.running}
        onSelect={props.onSelect}
      />
      <div className="preset-actions" data-tour="actions">
        <button
          type="button"
          className="btn primary"
          data-tour="start"
          onClick={props.onRun}
          disabled={!props.activeId || props.running}
        >
          {props.running ? <><span className="spinner" aria-hidden="true" /> Streaming</> : "Start stream"}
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

function StreamCard({
  output,
  running,
  billingMode,
  answerKind,
}: {
  output: string;
  running: boolean;
  billingMode: BillingMode;
  answerKind: "scripted" | "model";
}) {
  const outputRef = useRef<HTMLDivElement>(null);
  const unit = billingMode === "second" ? "second" : "token";
  useEffect(() => {
    if (running && outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output, running]);

  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">Stream</h2>
        <span className="hint">
          {answerKind === "model" ? "live model" : "scripted answer"} · one proof per {unit}
        </span>
      </div>
      <div
        className="terminal-output"
        ref={outputRef}
        aria-live="polite"
        aria-label="Stream output"
        tabIndex={0}
      >
        {output || (
          <span className="terminal-placeholder">
            Pick a meter and a prompt, then press Start stream. Use Walk away to stop early
            and pay only for {unit}s received.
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
  billingMode,
  answerKind,
}: {
  terminal: ReturnType<typeof useTerminal>;
  limits: ReturnType<typeof useWalletLimits>;
  billingMode: BillingMode;
  answerKind: "scripted" | "model";
}) {
  const running = terminal.phase === "streaming";
  return (
    <div className="terminal-layout">
      <div className="terminal-slot terminal-stream">
        <StreamCard
          output={terminal.output}
          running={running}
          billingMode={billingMode}
          answerKind={answerKind}
        />
      </div>
      <div className="terminal-slot terminal-meter">
        <MeterPanel meter={terminal.meter} phase={terminal.phase} billingMode={billingMode} />
      </div>
      <div className="terminal-slot terminal-receipt">
        {terminal.receipt ? (
          <ReceiptPanel receipt={terminal.receipt} />
        ) : (
          <ReceiptPlaceholder billingMode={billingMode} />
        )}
      </div>
      <div className="terminal-slot terminal-limits">
        <LimitsPanel limits={limits.limits} error={limits.error} onRetry={limits.reload} />
      </div>
      <div className="terminal-slot terminal-trace">
        <TracePanel trace={terminal.trace} />
      </div>
    </div>
  );
}

function modeHintFor(info: DemoInfo | null, billingMode: BillingMode): string {
  if (!info) return "";
  return billingMode === "second"
    ? `${info.pricePerSecondUsdc} USDC per second · ${info.wordsPerSecond} words/sec`
    : `${info.pricePerTokenUsdc} USDC per token`;
}

function useTerminalPage(onMutated: () => void, refreshNonce: number) {
  const demo = useDemoInfo(String(refreshNonce));
  const terminal = useTerminal();
  const limits = useWalletLimits(
    `${terminal.phase}:${terminal.receipt?.id ?? ""}:${refreshNonce}`,
  );
  const [selected, setSelected] = useState("explain");
  const [billingMode, setBillingMode] = useState<BillingMode>("token");
  const presets = demo.info?.presets ?? [];
  const activeId = presets.some((preset) => preset.id === selected)
    ? selected
    : presets[0]?.id ?? "";
  const running = terminal.phase === "streaming";
  const start = async () => {
    if (!activeId) return;
    await terminal.run(activeId, billingMode);
    onMutated();
  };
  const walk = async () => {
    await terminal.walkAway();
    onMutated();
  };
  const changeMode = (next: BillingMode) => {
    if (running || next === billingMode) return;
    setBillingMode(next);
    if (terminal.phase !== "idle") terminal.reset();
  };
  const displayPresets = presets.map((preset) =>
    billingMode === "second" && preset.hint
      ? { ...preset, detail: `${preset.seconds} sec. ${preset.hint}` }
      : preset,
  );
  return {
    demo,
    terminal,
    limits,
    presets: displayPresets,
    activeId,
    billingMode,
    modeHint: modeHintFor(demo.info, billingMode),
    setSelected,
    changeMode,
    start,
    walk,
    running,
  };
}

export function TerminalPage({
  onMutated,
  refreshNonce = 0,
}: {
  onMutated: () => void;
  refreshNonce?: number;
}) {
  const {
    demo,
    terminal,
    limits,
    presets,
    activeId,
    billingMode,
    modeHint,
    setSelected,
    changeMode,
    start,
    walk,
    running,
  } = useTerminalPage(onMutated, refreshNonce);
  const [guideRequested, setGuideRequested] = useState(() => !guideIsHidden());
  const closeGuide = () => {
    setGuideRequested(false);
    hideGuide();
  };
  const tourOpen = guideRequested && demo.info !== null;

  return (
    <div className="page">
      <TerminalHeader showGuide={tourOpen} onOpenGuide={() => setGuideRequested(true)} />
      {demo.error ? (
        <Notice kind="error" title="Could not load the demo">
          {demo.error}
          <div className="notice-actions">
            <button type="button" className="btn sm" onClick={demo.reload}>Try again</button>
          </div>
        </Notice>
      ) : null}
      {terminal.error ? (
        <Notice kind="error" title="The stream stopped">{terminal.error}</Notice>
      ) : null}
      {demo.info ? <ModeBanner info={demo.info} billingMode={billingMode} /> : null}
      {tourOpen ? <GuidedTour steps={TERMINAL_TOUR} onClose={closeGuide} /> : null}
      {demo.info ? (
        <TerminalControls
          presets={presets}
          activeId={activeId}
          billingMode={billingMode}
          modeHint={modeHint}
          running={running}
          settled={terminal.phase === "settled"}
          onSelect={setSelected}
          onModeChange={changeMode}
          onRun={() => void start()}
          onWalk={() => void walk()}
          onReset={terminal.reset}
        />
      ) : !demo.error ? (
        <div className="skeleton skeleton-card" role="status" aria-label="Loading demo prompts" />
      ) : null}
      <TerminalLayout
        terminal={terminal}
        limits={limits}
        billingMode={billingMode}
        answerKind={demo.info?.mode.tokens ?? "scripted"}
      />
    </div>
  );
}
