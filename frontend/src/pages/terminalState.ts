import type {
  ChallengeEvent,
  SessionOutcome,
  SessionReceipt,
  StreamEvent,
  TokenEvent,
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
  tokensDelivered: number;
  totalTokens: number;
  committedUsdc: string;
  budgetUsdc: string;
  leftUsdc: string;
  pricePerTokenUsdc: string;
  maxTokens: number;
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

const OUTCOME_TITLE: Record<SessionOutcome, string> = {
  completed: "Answer complete. Closed with the latest commitment.",
  walked_away: "Walked away. Closed with the latest commitment.",
  budget_exhausted: "Session budget reached. Stream stopped at the cap.",
};

function meterFromChallenge(event: ChallengeEvent): TerminalMeter {
  return {
    tokensDelivered: 0,
    totalTokens: event.totalTokens,
    committedUsdc: "0",
    budgetUsdc: event.budgetUsdc,
    leftUsdc: event.budgetUsdc,
    pricePerTokenUsdc: event.pricePerTokenUsdc,
    maxTokens: event.maxTokens,
  };
}

function meterFromToken(previous: TerminalMeter, event: TokenEvent): TerminalMeter {
  return {
    ...previous,
    tokensDelivered: event.tokensDelivered,
    totalTokens: event.totalTokens,
    committedUsdc: event.committedUsdc,
    leftUsdc: event.leftUsdc,
    budgetUsdc: event.budgetUsdc,
  };
}

function meterFromReceipt(previous: TerminalMeter | null, receipt: SessionReceipt): TerminalMeter {
  return {
    tokensDelivered: receipt.tokensDelivered,
    totalTokens: receipt.totalTokens,
    committedUsdc: receipt.committedUsdc,
    budgetUsdc: receipt.budgetUsdc,
    leftUsdc: receipt.leftUsdc,
    pricePerTokenUsdc: receipt.pricePerTokenUsdc,
    maxTokens: previous?.maxTokens ?? receipt.tokensDelivered,
  };
}

function receiptDetail(receipt: SessionReceipt): string {
  const head = `${receipt.tokensDelivered} tokens · ${receipt.committedUsdc} USDC paid · ${receipt.leftUsdc} USDC left`;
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
    `${event.pricePerTokenUsdc} USDC per token · budget ${event.budgetUsdc} USDC` +
    ` · cap ${event.maxTokens} tokens`;
  return addTrace(next, {
    mark: "402",
    title: "402 challenge: channel mode",
    detail,
    tone: "info",
  });
}

function tokenState(state: TerminalState, event: TokenEvent): TerminalState {
  const next: TerminalState = {
    ...state,
    output: state.output + event.text,
    meter: state.meter ? meterFromToken(state.meter, event) : null,
  };
  if (event.index !== 1 && event.index % TRACE_EVERY_TOKENS !== 0) return next;
  return addTrace(next, {
    mark: "SIG",
    title: `Commitment #${event.index} signed and verified`,
    detail: `${event.committedUsdc} USDC cumulative · ${event.leftUsdc} USDC left`,
    tone: "ok",
  });
}

function applyStreamEvent(state: TerminalState, event: StreamEvent): TerminalState {
  if (event.type === "challenge") return challengeState(state, event);
  if (event.type === "token") return tokenState(state, event);
  const next: TerminalState = {
    ...state,
    phase: "settled",
    receipt: event.receipt,
    meter: meterFromReceipt(state.meter, event.receipt),
  };
  return addTrace(next, {
    mark: "END",
    title: OUTCOME_TITLE[event.receipt.outcome],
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
        title: OUTCOME_TITLE[action.receipt.outcome],
        detail: receiptDetail(action.receipt),
        tone: "warn",
      });
    }
    case "error":
      return { ...state, phase: "idle", error: action.message };
  }
}
