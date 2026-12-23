import type {
  BillingMode,
  ChallengeEvent,
  MeteredChunkEvent,
  SessionOutcome,
  SessionReceipt,
  StreamEvent,
} from "../api/types.js";

const TRACE_LIMIT = 60;
const TRACE_EVERY_TOKENS = 25;

export type TraceTone = "info" | "ok" | "warn" | "bad";

export type TraceEntry = {
  id: number;
  mark: string;
  title: string;
  detail: string;
  tone: TraceTone;
};

export type TerminalPhase = "idle" | "streaming" | "settled";

export type TerminalMeter = {
  billingMode: BillingMode;
  unitsDelivered: number;
  totalUnits: number | null;
  maxUnits: number;
  committedUsdc: string;
  budgetUsdc: string;
  leftUsdc: string;
  pricePerUnitUsdc: string;
};

export type TerminalState = {
  phase: TerminalPhase;
  presetId: string | null;
  output: string;
  meter: TerminalMeter | null;
  trace: TraceEntry[];
  receipt: SessionReceipt | null;
  error: string | null;
  nextTraceId: number;
};

export type TerminalAction =
  | { type: "reset" }
  | { type: "start"; presetId: string }
  | { type: "event"; event: StreamEvent }
  | { type: "walked"; receipt: SessionReceipt }
  | { type: "error"; message: string };

export const INITIAL_TERMINAL_STATE: TerminalState = {
  phase: "idle",
  presetId: null,
  output: "",
  meter: null,
  trace: [],
  receipt: null,
  error: null,
  nextTraceId: 1,
};

function outcomeTitle(outcome: SessionOutcome, billingMode: BillingMode): string {
  const unit = billingMode === "second" ? "seconds" : "tokens";
  if (outcome === "completed") return `Answer complete. Paid for ${unit} received.`;
  if (outcome === "walked_away") return `Walked away. Paid for ${unit} received.`;
  return "Budget limit reached. Stream stopped at the limit.";
}

function meterFromChallenge(event: ChallengeEvent): TerminalMeter {
  if (event.billingMode === "second") {
    return {
      billingMode: "second",
      unitsDelivered: 0,
      totalUnits: event.totalSeconds,
      maxUnits: event.maxSeconds,
      committedUsdc: "0",
      budgetUsdc: event.budgetUsdc,
      leftUsdc: event.budgetUsdc,
      pricePerUnitUsdc: event.pricePerSecondUsdc,
    };
  }
  return {
    billingMode: "token",
    unitsDelivered: 0,
    totalUnits: event.totalTokens,
    maxUnits: event.maxTokens,
    committedUsdc: "0",
    budgetUsdc: event.budgetUsdc,
    leftUsdc: event.budgetUsdc,
    pricePerUnitUsdc: event.pricePerTokenUsdc,
  };
}

function meterFromChunk(previous: TerminalMeter, event: MeteredChunkEvent): TerminalMeter {
  const unitsDelivered =
    event.billingMode === "second" ? event.secondsDelivered : event.tokensDelivered;
  const totalUnits = event.billingMode === "second" ? event.totalSeconds : event.totalTokens;
  return {
    ...previous,
    unitsDelivered,
    totalUnits,
    committedUsdc: event.committedUsdc,
    leftUsdc: event.leftUsdc,
    budgetUsdc: event.budgetUsdc,
  };
}

function meterFromReceipt(previous: TerminalMeter | null, receipt: SessionReceipt): TerminalMeter {
  if (receipt.billingMode === "second") {
    return {
      billingMode: "second",
      unitsDelivered: receipt.secondsDelivered,
      totalUnits: receipt.totalSeconds,
      maxUnits: previous?.maxUnits ?? receipt.secondsDelivered,
      committedUsdc: receipt.committedUsdc,
      budgetUsdc: receipt.budgetUsdc,
      leftUsdc: receipt.leftUsdc,
      pricePerUnitUsdc: receipt.pricePerSecondUsdc,
    };
  }
  return {
    billingMode: "token",
    unitsDelivered: receipt.tokensDelivered,
    totalUnits: receipt.totalTokens,
    maxUnits: previous?.maxUnits ?? receipt.tokensDelivered,
    committedUsdc: receipt.committedUsdc,
    budgetUsdc: receipt.budgetUsdc,
    leftUsdc: receipt.leftUsdc,
    pricePerUnitUsdc: receipt.pricePerTokenUsdc,
  };
}

function receiptDetail(receipt: SessionReceipt): string {
  const delivered =
    receipt.billingMode === "second"
      ? `${receipt.secondsDelivered} seconds`
      : `${receipt.tokensDelivered} tokens`;
  const head = `${delivered} · ${receipt.committedUsdc} USDC paid · ${receipt.leftUsdc} USDC left`;
  if (receipt.settlement.mode === "simulated") return `${head} · simulated close`;
  return `${head} · tx ${receipt.settlement.txHash ?? ""}`;
}

function addTrace(state: TerminalState, entry: Omit<TraceEntry, "id">): TerminalState {
  const trace = [...state.trace, { ...entry, id: state.nextTraceId }].slice(-TRACE_LIMIT);
  return { ...state, trace, nextTraceId: state.nextTraceId + 1 };
}

function challengeState(state: TerminalState, event: ChallengeEvent): TerminalState {
  const next = { ...state, meter: meterFromChallenge(event) };
  const detail =
    event.billingMode === "second"
      ? `${event.pricePerSecondUsdc} USDC per second · ${event.wordsPerSecond} words/sec` +
        ` · budget ${event.budgetUsdc} USDC · limit ${event.maxSeconds} seconds`
      : `${event.pricePerTokenUsdc} USDC per token · budget ${event.budgetUsdc} USDC` +
        ` · limit ${event.maxTokens} tokens`;
  return addTrace(next, {
    mark: "402",
    title: "402 payment request",
    detail,
    tone: "info",
  });
}

function chunkState(state: TerminalState, event: MeteredChunkEvent): TerminalState {
  const next: TerminalState = {
    ...state,
    output: state.output + event.text,
    meter: state.meter ? meterFromChunk(state.meter, event) : null,
  };
  const isSecond = event.billingMode === "second";
  if (!isSecond && event.index !== 1 && event.index % TRACE_EVERY_TOKENS !== 0) return next;
  return addTrace(next, {
    mark: "SIGN",
    title: `Payment proof #${event.index} signed and verified`,
    detail:
      `${event.committedUsdc} USDC total · ${event.leftUsdc} USDC left` +
      (isSecond ? " · 1 second" : ""),
    tone: "ok",
  });
}

function applyStreamEvent(state: TerminalState, event: StreamEvent): TerminalState {
  if (event.type === "challenge") return challengeState(state, event);
  if (event.type === "token" || event.type === "tick") return chunkState(state, event);
  if (event.type === "error") return { ...state, error: event.message };
  const next: TerminalState = {
    ...state,
    phase: "settled",
    receipt: event.receipt,
    meter: meterFromReceipt(state.meter, event.receipt),
  };
  return addTrace(next, {
    mark: "END",
    title: outcomeTitle(event.receipt.outcome, event.receipt.billingMode),
    detail: receiptDetail(event.receipt),
    tone: event.receipt.outcome === "budget_exhausted" ? "warn" : "ok",
  });
}

export function terminalReducer(state: TerminalState, action: TerminalAction): TerminalState {
  switch (action.type) {
    case "reset":
      return INITIAL_TERMINAL_STATE;
    case "start":
      return { ...INITIAL_TERMINAL_STATE, phase: "streaming", presetId: action.presetId };
    case "event":
      return applyStreamEvent(state, action.event);
    case "walked": {
      const next: TerminalState = {
        ...state,
        phase: "settled",
        receipt: action.receipt,
        meter: meterFromReceipt(state.meter, action.receipt),
      };
      return addTrace(next, {
        mark: "STOP",
        title: outcomeTitle(action.receipt.outcome, action.receipt.billingMode),
        detail: receiptDetail(action.receipt),
        tone: "warn",
      });
    }
    case "error":
      return { ...state, phase: "idle", error: action.message };
  }
}
