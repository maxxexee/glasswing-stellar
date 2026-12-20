import type {
  ChallengeEvent,
  ChannelSummary,
  ChannelView,
  CommitmentView,
  DemoInfo,
  DemoPreset,
  Health,
  SessionOutcome,
  SessionReceipt,
  StreamEvent,
  StreamRow,
  TokenEvent,
} from "../api/types.js";
import { formatUnits } from "./units.js";
import { createPreviewWallet } from "./walletMock.js";

const DECIMALS = 7;
const PRICE_USDC = "0.0001";
const BUDGET_USDC = "0.02";
const PRICE_UNITS = 1_000n;
const BUDGET_UNITS = 200_000n;
const MAX_TOKENS = 200;
const ROW_LIMIT = 240;
const INTERVAL_MS = 35;
const CHANNEL_ADDRESS = "CAUDISZAJOSHSXL5JB7RY25GIHFHKY6Z2NPSX7BPXDHGYGBTCYNUTDDE";
const OWNER = "GDEPLEBO5YZUR6H2SRGPSQC55LKRJB5YYJZMUKLCMWL664VIVWASPEFQ";
const PROVIDER = "GDRKAEMMF2JMF6HBECGYSK3CH7MB52PB2GPEUWT6RUNII7C5DDTYE7PP";
const COMMITMENT_KEY = "GCCS7PMALWMR6KGDQPX7E5D7YGDPHHEJYSJS3FBGMWCWF2B4UTCKYXN6";
const SIMULATED_NOTE =
  "Simulated close. No channel contract is deployed yet. This receipt is not an on-chain transaction.";
const CHANNEL_LABEL = "Demo inference channel";

type PresetText = { id: string; label: string; hint: string; text: string };

const EXPLAIN = [
  "MPP is a payment protocol for HTTP. A client asks for a paid resource and gets a 402",
  "challenge. It signs a payment, retries, and gets the answer. In channel mode the client",
  "opens one Stellar payment channel, then pays by signing cumulative commitments off chain.",
  "The gateway verifies each commitment before it releases the next token. Glasswing adds a",
  "session budget, so an agent can stream per-token payments to one inference provider and",
  "never spend more than the owner set.",
].join(" ");

const PRICING = [
  "Per-request pricing guesses what an answer will cost. A short reply overpays. A long reply",
  "loses money for the provider. Per-token pricing charges for the output that exists. x402",
  "pays per call, and Base Micropayments nets many calls every 60 seconds. Glasswing pays",
  "inside the stream, one commitment per token. The agent can stop mid-answer and pay for",
  "exactly the tokens it received. The provider settles once, and the rest of the session",
  "budget goes back to the owner.",
].join(" ");

const LAUNCH = [
  "Ship the payment rail first. Open a Stellar channel with USDC, one payee, and a session",
  "budget. Wire the gateway to a real model endpoint and meter output tokens. Publish the",
  "contract id and one close transaction. Then add a policy for daily budgets. Next, add a",
  "usage page for the provider. After that, add a client library for agents that handles 402,",
  "commitments, and walk away. Finally, write the limits page before a reviewer asks for it.",
].join(" ");

const LONG_PARAGRAPH = [
  "A streaming inference session pays for output as it arrives. Each token is a small unit of",
  "work. The gateway signs a new cumulative commitment before it releases the next token. The",
  "channel contract accepts any commitment up to the session budget and rejects anything",
  "above it. The provider does not have to trust the agent's meter. The agent does not have",
  "to prepay for tokens that do not exist. When the answer ends, or when the agent walks",
  "away mid-sentence, the provider settles the latest commitment in one transaction. The rest",
  "of the session budget returns to the owner. This paragraph repeats to show what happens",
  "when an answer is longer than the session budget allows.",
].join(" ");

const PRESETS: readonly PresetText[] = [
  {
    id: "explain",
    label: "Explain MPP in one answer",
    hint: "Short answer. Ends on its own, then settles.",
    text: EXPLAIN,
  },
  {
    id: "pricing",
    label: "Why pay per token?",
    hint: "Short answer. Compare per-call pricing with a stream.",
    text: PRICING,
  },
  {
    id: "launch",
    label: "Ship it: a five step plan",
    hint: "Short answer. Written for an agent.",
    text: LAUNCH,
  },
  {
    id: "long",
    label: "Long answer: hit the cap",
    hint: "More tokens than the budget allows. The stream must stop at the cap.",
    text: `${LONG_PARAGRAPH} `.repeat(4),
  },
];

function tokenize(text: string): string[] {
  const words = text.trim().split(/\s+/);
  return words.map((word, index) => (index === words.length - 1 ? word : `${word} `));
}

const PRESET_TOKENS = new Map(PRESETS.map((preset) => [preset.id, tokenize(preset.text)]));

function makeSignature(): string {
  const bytes = new Uint8Array(64);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function makeId(): string {
  return crypto.randomUUID();
}

type PreviewSession = {
  id: string;
  presetId: string;
  tokens: string[];
  delivered: number;
  committed: bigint;
  latest: CommitmentView;
  initialCommitment: CommitmentView;
  startedAt: string;
  endedAt: string | null;
  receipt: SessionReceipt | null;
  stopped: boolean;
};

const sessions = new Map<string, PreviewSession>();
const rows: StreamRow[] = [];
const wallet = createPreviewWallet(BUDGET_UNITS, PROVIDER, COMMITMENT_KEY);
let latestSessionId: string | null = null;
let installed = false;
const channelCreatedAt = new Date(Date.now() - 18 * 60_000).toISOString();

function buildReceipt(session: PreviewSession, outcome: SessionOutcome): SessionReceipt {
  return {
    id: session.id,
    channelAddress: CHANNEL_ADDRESS,
    network: "testnet",
    presetId: session.presetId,
    phase: "settled",
    outcome,
    tokensDelivered: session.delivered,
    totalTokens: session.tokens.length,
    committedUsdc: formatUnits(session.committed),
    budgetUsdc: BUDGET_USDC,
    leftUsdc: formatUnits(BUDGET_UNITS - session.committed),
    pricePerTokenUsdc: PRICE_USDC,
    latestCommitment: { ...session.latest },
    settlement: {
      mode: "simulated",
      txHash: null,
      ledger: null,
      closeEffectiveAtLedger: null,
      note: SIMULATED_NOTE,
    },
    startedAt: session.startedAt,
    endedAt: session.endedAt ?? new Date().toISOString(),
  };
}

function settleSession(id: string, outcome: SessionOutcome): SessionReceipt | null {
  const session = sessions.get(id);
  if (!session) return null;
  if (session.receipt) return session.receipt;
  session.stopped = true;
  session.endedAt = new Date().toISOString();
  session.receipt = buildReceipt(session, outcome);
  wallet.settle(session.committed, session.endedAt);
  return session.receipt;
}

function seedHistory(): void {
  const allTokens = PRESET_TOKENS.get("explain") ?? [];
  const tokens = allTokens.slice(0, 25);
  const started = new Date(Date.now() - 18 * 60_000);
  const initial = { amountUnits: "0", signature: makeSignature() };
  const session: PreviewSession = {
    id: "preview-seed-session",
    presetId: "explain",
    tokens,
    delivered: 0,
    committed: 0n,
    latest: { ...initial },
    initialCommitment: initial,
    startedAt: started.toISOString(),
    endedAt: null,
    receipt: null,
    stopped: true,
  };
  sessions.set(session.id, session);
  tokens.forEach(() => {
    session.delivered += 1;
    session.committed += PRICE_UNITS;
    const signature = makeSignature();
    session.latest = { amountUnits: session.committed.toString(), signature };
    rows.push({
      id: `${session.id}:${session.delivered}`,
      sessionId: session.id,
      tokenIndex: session.delivered,
      tokens: session.delivered,
      cumulativeUsdc: formatUnits(session.committed),
      signature,
      createdAt: new Date(started.getTime() + session.delivered * INTERVAL_MS).toISOString(),
    });
  });
  session.endedAt = new Date(started.getTime() + tokens.length * INTERVAL_MS).toISOString();
  session.receipt = buildReceipt(session, "completed");
  wallet.seed(session.committed, session.endedAt);
  latestSessionId = session.id;
}
seedHistory();

function challengeFor(session: PreviewSession): ChallengeEvent {
  return {
    type: "challenge",
    sessionId: session.id,
    channelAddress: CHANNEL_ADDRESS,
    network: "testnet",
    protocol: "mpp",
    scheme: "channel",
    asset: "USDC",
    pricePerTokenUsdc: PRICE_USDC,
    pricePerTokenUnits: PRICE_UNITS.toString(),
    budgetUsdc: BUDGET_USDC,
    budgetUnits: BUDGET_UNITS.toString(),
    maxTokens: MAX_TOKENS,
    totalTokens: session.tokens.length,
    commitmentKey: COMMITMENT_KEY,
    initialCommitment: { ...session.initialCommitment },
  };
}

function startSession(presetId: string): ChallengeEvent | null {
  const tokens = PRESET_TOKENS.get(presetId);
  if (!tokens) return null;
  const id = makeId();
  const initialCommitment = { amountUnits: "0", signature: makeSignature() };
  const session: PreviewSession = {
    id,
    presetId,
    tokens,
    delivered: 0,
    committed: 0n,
    latest: { ...initialCommitment },
    initialCommitment,
    startedAt: new Date().toISOString(),
    endedAt: null,
    receipt: null,
    stopped: false,
  };
  sessions.set(id, session);
  latestSessionId = id;
  wallet.beginSession();
  return challengeFor(session);
}

function nextToken(sessionId: string): TokenEvent | null {
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (session.stopped) return null;
  if (session.delivered >= MAX_TOKENS || session.delivered >= session.tokens.length) return null;
  const text = session.tokens[session.delivered] ?? "";
  session.delivered += 1;
  session.committed += PRICE_UNITS;
  const signature = makeSignature();
  session.latest = { amountUnits: session.committed.toString(), signature };
  rows.push({
    id: `${session.id}:${session.delivered}`,
    sessionId: session.id,
    tokenIndex: session.delivered,
    tokens: session.delivered,
    cumulativeUsdc: formatUnits(session.committed),
    signature,
    createdAt: new Date().toISOString(),
  });
  if (rows.length > ROW_LIMIT) rows.splice(0, rows.length - ROW_LIMIT);
  return {
    type: "token",
    sessionId: session.id,
    index: session.delivered,
    text,
    totalTokens: session.tokens.length,
    tokensDelivered: session.delivered,
    commitment: { ...session.latest },
    committedUsdc: formatUnits(session.committed),
    leftUsdc: formatUnits(BUDGET_UNITS - session.committed),
    budgetUsdc: BUDGET_USDC,
  };
}

function demoInfo(): DemoInfo {
  const presets: DemoPreset[] = PRESETS.map((preset) => {
    const count = PRESET_TOKENS.get(preset.id)?.length ?? 0;
    return { id: preset.id, label: preset.label, detail: `${count} tokens. ${preset.hint}`, tokens: count };
  });
  return {
    channelAddress: CHANNEL_ADDRESS,
    pricePerTokenUsdc: PRICE_USDC,
    budgetUsdc: BUDGET_USDC,
    tokenIntervalMs: INTERVAL_MS,
    presets,
    mode: { tokens: "scripted", settlement: "simulated", note: SIMULATED_NOTE },
  };
}

function health(): Health {
  return {
    ok: true,
    network: "testnet",
    token: { code: "USDC", contract: null, decimals: DECIMALS },
    pricePerTokenUsdc: PRICE_USDC,
    channelCount: 1,
    configured: { channel: false, mpp: false },
  };
}

function channelSummaries(): ChannelSummary[] {
  return [
    {
      address: CHANNEL_ADDRESS,
      label: CHANNEL_LABEL,
      merchant: PROVIDER,
      status: "open",
      createdAt: channelCreatedAt,
    },
  ];
}

function channelView(): ChannelView {
  const latest = latestSessionId ? sessions.get(latestSessionId) : undefined;
  const committed = latest?.committed ?? 0n;
  const tokens = latest?.delivered ?? 0;
  const withdrawn = latest?.receipt ? committed : 0n;
  return {
    address: CHANNEL_ADDRESS,
    label: CHANNEL_LABEL,
    network: "testnet",
    status: "open",
    explorerUrl: null,
    owner: OWNER,
    merchant: PROVIDER,
    budgetUsdc: BUDGET_USDC,
    committedUsdc: formatUnits(committed),
    withdrawnUsdc: formatUnits(withdrawn),
    leftUsdc: formatUnits(BUDGET_UNITS - committed),
    tokens,
    policy: {
      sessionBudgetUsdc: BUDGET_USDC,
      pricePerTokenUsdc: PRICE_USDC,
      payee: PROVIDER,
      refundWaitingLedgers: 17_280,
      commitmentKey: COMMITMENT_KEY,
    },
  };
}

function streamRows(address: string, limit: number): StreamRow[] {
  if (address !== CHANNEL_ADDRESS) return [];
  return rows.slice(-limit).reverse();
}

function sseResponse(challenge: ChallengeEvent, signal?: AbortSignal): Response {
  const session = sessions.get(challenge.sessionId);
  const encoder = new TextEncoder();
  let timer = 0;
  let finished = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: StreamEvent): void => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          finished = true;
        }
      };
      const finish = (receipt?: SessionReceipt | null): void => {
        if (finished) return;
        window.clearTimeout(timer);
        if (receipt) send({ type: "receipt", receipt });
        finished = true;
        try {
          controller.close();
        } catch {
          /* The reader already closed the stream. */
        }
      };
      const onAbort = (): void => {
        if (session) session.stopped = true;
        finish();
      };
      if (!session || signal?.aborted) return;
      signal?.addEventListener("abort", onAbort, { once: true });
      send(challenge);
      const step = (): void => {
        if (finished || !session || session.stopped) return;
        if (session.delivered >= session.tokens.length || session.delivered >= MAX_TOKENS) {
          const outcome: SessionOutcome =
            session.delivered >= session.tokens.length ? "completed" : "budget_exhausted";
          finish(settleSession(session.id, outcome));
          return;
        }
        send(nextToken(session.id) as TokenEvent);
        timer = window.setTimeout(step, INTERVAL_MS);
      };
      timer = window.setTimeout(step, INTERVAL_MS);
    },
    cancel() {
      if (session) session.stopped = true;
      finished = true;
      window.clearTimeout(timer);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function handleChannelApi(method: string, path: string, url: URL): Response | null {
  if (method === "GET" && path === "/api/channels") {
    return jsonResponse({ channels: channelSummaries() });
  }
  const streamsMatch = /^\/api\/channels\/([^/]+)\/streams$/.exec(path);
  if (method === "GET" && streamsMatch) {
    const address = decodeURIComponent(streamsMatch[1] ?? "");
    const limit = Number(url.searchParams.get("limit") ?? "25");
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, ROW_LIMIT) : 25;
    return jsonResponse({ streams: streamRows(address, safeLimit) });
  }
  const channelMatch = /^\/api\/channels\/([^/]+)$/.exec(path);
  if (method !== "GET" || !channelMatch) return null;
  const address = decodeURIComponent(channelMatch[1] ?? "");
  if (address !== CHANNEL_ADDRESS) {
    return jsonResponse({ code: "channel_not_found", message: "No channel with that address." }, 404);
  }
  return jsonResponse(channelView());
}

function handleApi(url: URL, init?: RequestInit): Response {
  const method = (init?.method ?? "GET").toUpperCase();
  const path = url.pathname;

  if (method === "GET" && path === "/api/health") return jsonResponse(health());
  if (method === "GET" && path === "/api/demo") return jsonResponse(demoInfo());
  if (method === "GET" && path === "/api/x402/wallet") return jsonResponse(wallet.view());
  const channelResponse = handleChannelApi(method, path, url);
  if (channelResponse) return channelResponse;

  if (method === "GET" && path === "/api/demo/stream") {
    const presetId = url.searchParams.get("presetId") ?? "";
    if (!wallet.canOpen()) {
      return jsonResponse({ code: "cumulative_cap", message: "Agent wallet rolling limit reached." }, 402);
    }
    const challenge = startSession(presetId);
    if (!challenge) {
      return jsonResponse({ code: "invalid_preset", message: "Pick a preset from GET /api/demo." }, 400);
    }
    return sseResponse(challenge, init?.signal ?? undefined);
  }

  const settleMatch = /^\/api\/sessions\/([^/]+)\/settle$/.exec(path);
  if (method === "POST" && settleMatch) {
    const id = decodeURIComponent(settleMatch[1] ?? "");
    const receipt = settleSession(id, "walked_away");
    if (!receipt) return jsonResponse({ code: "session_not_found", message: "No session with that id." }, 404);
    return jsonResponse({ receipt });
  }

  return jsonResponse({ code: "not_found", message: "This preview has no such route." }, 404);
}

export function installPreviewGateway(): void {
  if (installed) return;
  installed = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (raw.startsWith("/api/") || raw.includes("/api/")) {
      const url = new URL(raw, "http://preview.local");
      return handleApi(url, init);
    }
    return nativeFetch(input, init);
  };
}
