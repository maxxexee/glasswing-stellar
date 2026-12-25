import { useEffect, useRef, useState } from "react";

import { CUSTOM_PRESET_ID } from "../api/stream.js";
import type { BillingMode, DemoInfo, DemoPreset } from "../api/types.js";
import { GuidedTour } from "../ui/GuidedTour.js";
import { Notice } from "../ui/Notice.js";
import { LimitsPanel } from "../ui/LimitsPanel.js";
import { MeterPanel } from "../ui/MeterPanel.js";
import { ModeBanner } from "../ui/ModeBanner.js";
import { PresetPicker } from "../ui/PresetPicker.js";
import { ProofStrip } from "../ui/ProofStrip.js";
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
  promptEnabled: boolean;
  promptMaxChars: number;
  prompt: string;
  canStart: boolean;
  runLabel: string;
  onPromptChange: (value: string) => void;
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
          Ask the live model your own question, or pick a reproducible preset. Each token or
          second adds a signed payment proof. The gateway verifies each proof before it releases
          the next unit, and the stream stops at the session budget.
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

type PromptFieldProps = {
  enabled: boolean;
  maxChars: number;
  value: string;
  running: boolean;
  onChange: (value: string) => void;
};

function LivePromptField(props: PromptFieldProps) {
  if (!props.enabled) return null;
  return (
    <div className="prompt-row" data-tour="prompt">
      <label className="prompt-label" htmlFor="live-prompt">
        Ask the live model anything
      </label>
      <div className="prompt-line">
        <input
          id="live-prompt"
          type="text"
          className="prompt-input"
          value={props.value}
          maxLength={props.maxChars}
          placeholder="Type a question. The model writes the answer live."
          onChange={(event) => props.onChange(event.target.value)}
          disabled={props.running}
          autoComplete="off"
        />
        <span className="hint">
          {props.value.length}/{props.maxChars}
        </span>
      </div>
      <p className="hint">
        Each model token adds one signed payment proof. Leave this empty to run a
        reproducible preset below.
      </p>
    </div>
  );
}

function TerminalControls(props: ControlsProps) {
  return (
    <>
      <LivePromptField
        enabled={props.promptEnabled}
        maxChars={props.promptMaxChars}
        value={props.prompt}
        running={props.running}
        onChange={props.onPromptChange}
      />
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
        legend={props.promptEnabled ? "Or pick a reproducible test" : "Choose a prompt"}
        disabled={props.running}
        onSelect={props.onSelect}
      />
      <div className="preset-actions" data-tour="actions">
        <button
          type="button"
          className="btn primary"
          data-tour="start"
          onClick={props.onRun}
          disabled={!props.canStart || props.running}
        >
          {props.running ? <><span className="spinner" aria-hidden="true" /> Streaming</> : props.runLabel}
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
            Type a question and ask the live model, or pick a preset. Use Walk away to stop
            early and pay only for {unit}s received.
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

function TerminalStatus({
  info,
  error,
  streamError,
  receipt,
  billingMode,
  tourOpen,
  onRetry,
  onCloseGuide,
}: {
  info: DemoInfo | null;
  error: string | null;
  streamError: string | null;
  receipt: ReturnType<typeof useTerminal>["receipt"];
  billingMode: BillingMode;
  tourOpen: boolean;
  onRetry: () => void;
  onCloseGuide: () => void;
}) {
  return (
    <>
      {error ? (
        <Notice kind="error" title="Could not load the demo">
          {error}
          <div className="notice-actions">
            <button type="button" className="btn sm" onClick={onRetry}>
              Try again
            </button>
          </div>
        </Notice>
      ) : null}
      {streamError ? (
        <Notice kind="error" title="The stream stopped">
          {streamError}
        </Notice>
      ) : null}
      {info ? <ProofStrip info={info} receipt={receipt} /> : null}
      {info ? <ModeBanner info={info} billingMode={billingMode} /> : null}
      {tourOpen ? <GuidedTour steps={TERMINAL_TOUR} onClose={onCloseGuide} /> : null}
    </>
  );
}

function modeHintFor(info: DemoInfo | null, billingMode: BillingMode): string {
  if (!info) return "";
  if (billingMode === "token") return `${info.pricePerTokenUsdc} USDC per token`;
  return info.mode.tokens === "scripted"
    ? `${info.pricePerSecondUsdc} USDC per second · ${info.tokensPerSecond} scripted tokens/sec`
    : `${info.pricePerSecondUsdc} USDC per second · billed per elapsed second`;
}

function useTerminalPage(onMutated: () => void, refreshNonce: number) {
  const demo = useDemoInfo(String(refreshNonce));
  const terminal = useTerminal();
  const limits = useWalletLimits(
    `${terminal.phase}:${terminal.receipt?.id ?? ""}:${refreshNonce}`,
  );
  const [selected, setSelected] = useState("explain");
  const [prompt, setPrompt] = useState("");
  const [billingMode, setBillingMode] = useState<BillingMode>("token");
  const presets = demo.info?.presets ?? [];
  const promptEnabled = demo.info?.prompt.enabled ?? false;
  const promptMaxChars = demo.info?.prompt.maxChars ?? 500;
  const activeId = presets.some((preset) => preset.id === selected)
    ? selected
    : presets[0]?.id ?? "";
  const usingPrompt = promptEnabled && prompt.trim() !== "";
  const running = terminal.phase === "streaming";
  const start = async () => {
    if (usingPrompt) {
      await terminal.run(CUSTOM_PRESET_ID, billingMode, prompt.trim());
    } else {
      if (!activeId) return;
      await terminal.run(activeId, billingMode);
    }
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
  const choosePreset = (id: string) => {
    setSelected(id);
    if (prompt !== "") setPrompt("");
  };
  const changePrompt = (value: string) => {
    setPrompt(value);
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
    activeId: usingPrompt ? "" : activeId,
    billingMode,
    modeHint: modeHintFor(demo.info, billingMode),
    prompt,
    promptEnabled,
    promptMaxChars,
    canStart: usingPrompt || Boolean(activeId),
    runLabel: usingPrompt ? "Ask live model" : "Start stream",
    setSelected: choosePreset,
    setPrompt: changePrompt,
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
    prompt,
    promptEnabled,
    promptMaxChars,
    canStart,
    runLabel,
    setSelected,
    setPrompt,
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
      <TerminalStatus
        info={demo.info}
        error={demo.error}
        streamError={terminal.error}
        receipt={terminal.receipt}
        billingMode={billingMode}
        tourOpen={tourOpen}
        onRetry={demo.reload}
        onCloseGuide={closeGuide}
      />
      {demo.info ? (
        <TerminalControls
          presets={presets}
          activeId={activeId}
          billingMode={billingMode}
          modeHint={modeHint}
          running={running}
          settled={terminal.phase === "settled"}
          promptEnabled={promptEnabled}
          promptMaxChars={promptMaxChars}
          prompt={prompt}
          canStart={canStart}
          runLabel={runLabel}
          onPromptChange={setPrompt}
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
