import type {
  BillingMode,
  ChallengeEvent,
  CommitmentView,
  DemoInfo,
  DemoPreset,
  Health,
  MeteredChunkEvent,
  SessionOutcome,
  SessionReceipt,
  StreamEvent,
  StreamRow,
  TokenEvent,
} from "../api/types.js";
import {
  BUDGET_UNITS,
  BUDGET_USDC,
  CHANNEL_ADDRESS,
  COMMITMENT_KEY,
  handleChannelApi,
  PRICE_SECOND_USDC,
  PRICE_USDC,
  PROVIDER,
  type ChannelApiDeps,
} from "./channelApi.js";
import { headerValue, jsonResponse } from "./http.js";
import { handleMerchantMock } from "./merchantMock.js";
import {
  PRESETS,
  PRESET_SECONDS,
  PRESET_TOKENS,
  TOKENS_PER_SECOND,
} from "./presets.js";
import {
  paywallInfo,
  previewItemProof,
  previewItemPurchase,
  previewItemQuote,
  type PaywallDeps,
} from "./previewPaywall.js";
import { formatUnits } from "./units.js";
import { createPreviewWallet } from "./walletMock.js";

const DECIMALS = 7;
const PRICE_UNITS = 1_000n;
const PRICE_SECOND_UNITS = 40_000n;
const ROW_LIMIT = 240;
const INTERVAL_MS = 35;
const SECOND_INTERVAL_MS = 1_000;
const SIMULATED_NOTE =
  "Simulated close. No on-chain settlement was made. This receipt is not an on-chain transaction.";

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

function priceUnitsFor(billingMode: BillingMode): bigint {
  return billingMode === "second" ? PRICE_SECOND_UNITS : PRICE_UNITS;
}

function maxUnitsFor(billingMode: BillingMode): number {
  return Number(BUDGET_UNITS / priceUnitsFor(billingMode));
}

type PreviewSession = {
  id: string;
  presetId: string;
  billingMode: BillingMode;
  units: string[];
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
const channelCreatedAt = new Date(Date.now() - 18 * 60_000).toISOString();

function buildReceipt(session: PreviewSession, outcome: SessionOutcome): SessionReceipt {
  const base = {
    id: session.id,
    channelAddress: CHANNEL_ADDRESS,
    network: "testnet" as const,
    presetId: session.presetId,
    phase: "settled" as const,
    outcome,
    committedUsdc: formatUnits(session.committed),
    budgetUsdc: BUDGET_USDC,
    leftUsdc: formatUnits(BUDGET_UNITS - session.committed),
    latestCommitment: { ...session.latest },
    settlement: {
      mode: "simulated" as const,
      txHash: null,
      ledger: null,
      closeEffectiveAtLedger: null,
      note: SIMULATED_NOTE,
    },
    startedAt: session.startedAt,
    endedAt: session.endedAt ?? new Date().toISOString(),
  };
  if (session.billingMode === "second") {
    return {
      ...base,
      billingMode: "second",
      secondsDelivered: session.delivered,
      totalSeconds: session.units.length,
      pricePerSecondUsdc: PRICE_SECOND_USDC,
    };
  }
  return {
    ...base,
    billingMode: "token",
    tokensDelivered: session.delivered,
    totalTokens: session.units.length,
    pricePerTokenUsdc: PRICE_USDC,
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

function pushRow(row: StreamRow): void {
  rows.push(row);
  if (rows.length > ROW_LIMIT) rows.splice(0, rows.length - ROW_LIMIT);
}

function paywallDeps(): PaywallDeps {
  return {
    channelAddress: CHANNEL_ADDRESS,
    simulatedNote: SIMULATED_NOTE,
    wallet,
    pushRow,
    newId: makeId,
    newSignature: makeSignature,
  };
}

function seedHistory(): void {
  const allTokens = PRESET_TOKENS.get("explain") ?? [];
  const tokens = allTokens.slice(0, 25);
  const started = new Date(Date.now() - 18 * 60_000);
  const initial = { amountUnits: "0", signature: makeSignature() };
  const session: PreviewSession = {
    id: "preview-seed-session",
    presetId: "explain",
    billingMode: "token",
    units: tokens,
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
      billingMode: "token",
      unitIndex: session.delivered,
      units: session.delivered,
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
  const base = {
    type: "challenge" as const,
    sessionId: session.id,
    channelAddress: CHANNEL_ADDRESS,
    network: "testnet" as const,
    protocol: "mpp" as const,
    scheme: "channel" as const,
    asset: "USDC",
    budgetUsdc: BUDGET_USDC,
    budgetUnits: BUDGET_UNITS.toString(),
    commitmentKey: COMMITMENT_KEY,
    initialCommitment: { ...session.initialCommitment },
  };
  if (session.billingMode === "second") {
    return {
      ...base,
      billingMode: "second",
      pricePerSecondUsdc: PRICE_SECOND_USDC,
      pricePerSecondUnits: PRICE_SECOND_UNITS.toString(),
      maxSeconds: Math.min(session.units.length, maxUnitsFor("second")),
      totalSeconds: session.units.length,
      tokensPerSecond: TOKENS_PER_SECOND,
    };
  }
  return {
    ...base,
    billingMode: "token",
    pricePerTokenUsdc: PRICE_USDC,
    pricePerTokenUnits: PRICE_UNITS.toString(),
    maxTokens: Math.min(session.units.length, maxUnitsFor("token")),
    totalTokens: session.units.length,
  };
}

function startSession(presetId: string, billingMode: BillingMode): ChallengeEvent | null {
  const units =
    billingMode === "second" ? PRESET_SECONDS.get(presetId) : PRESET_TOKENS.get(presetId);
  if (!units) return null;
  const id = makeId();
  const initialCommitment = { amountUnits: "0", signature: makeSignature() };
  const session: PreviewSession = {
    id,
    presetId,
    billingMode,
    units,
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

function nextChunk(sessionId: string): MeteredChunkEvent | null {
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (session.stopped) return null;
  if (session.delivered >= session.units.length) return null;
  if (session.delivered >= maxUnitsFor(session.billingMode)) return null;
  const text = session.units[session.delivered] ?? "";
  session.delivered += 1;
  session.committed += priceUnitsFor(session.billingMode);
  const signature = makeSignature();
  session.latest = { amountUnits: session.committed.toString(), signature };
  pushRow({
    id: `${session.id}:${session.delivered}`,
    sessionId: session.id,
    billingMode: session.billingMode,
    unitIndex: session.delivered,
    units: session.delivered,
    cumulativeUsdc: formatUnits(session.committed),
    signature,
    createdAt: new Date().toISOString(),
  });
  const common = {
    sessionId: session.id,
    index: session.delivered,
    text,
    commitment: { ...session.latest },
    committedUsdc: formatUnits(session.committed),
    leftUsdc: formatUnits(BUDGET_UNITS - session.committed),
    budgetUsdc: BUDGET_USDC,
  };
  if (session.billingMode === "second") {
    return {
      ...common,
      type: "tick",
      billingMode: "second",
      totalSeconds: session.units.length,
      secondsDelivered: session.delivered,
    };
  }
  const tokenEvent: TokenEvent = {
    ...common,
    type: "token",
    billingMode: "token",
    totalTokens: session.units.length,
    tokensDelivered: session.delivered,
  };
  return tokenEvent;
}

function demoInfo(): DemoInfo {
  const presets: DemoPreset[] = PRESETS.map((preset) => {
    const count = PRESET_TOKENS.get(preset.id)?.length ?? 0;
    return {
      id: preset.id,
      label: preset.label,
      detail: `${count} tokens. ${preset.hint}`,
      hint: preset.hint,
      tokens: count,
      seconds: Math.ceil(count / TOKENS_PER_SECOND),
    };
  });
  return {
    channelAddress: CHANNEL_ADDRESS,
    pricePerTokenUsdc: PRICE_USDC,
    pricePerSecondUsdc: PRICE_SECOND_USDC,
    budgetUsdc: BUDGET_USDC,
    tokenIntervalMs: INTERVAL_MS,
    secondIntervalMs: SECOND_INTERVAL_MS,
    tokensPerSecond: TOKENS_PER_SECOND,
    presets,
    prompt: { enabled: false, maxChars: 500 },
    proof: { channelExplorerUrl: null, latestSettlement: null },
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
    configured: { channel: false, mpp: false, feeRelay: false },
    fee: {
      bps: 25,
      sweepMinUsdc: "1",
      recipientConfigured: true,
      hosted: true,
      note: "Preview fee model: 25 bps accrues in the channel contract, sweeps at 1 USDC, and is waived below that threshold on close.",
    },
  };
}

function channelDeps(): ChannelApiDeps {
  return {
    createdAt: channelCreatedAt,
    rows,
    latest: () => {
      const latest = latestSessionId ? sessions.get(latestSessionId) : undefined;
      return latest
        ? {
            committed: latest.committed,
            hasReceipt: latest.receipt !== null,
            billingMode: latest.billingMode,
            delivered: latest.delivered,
          }
        : undefined;
    },
  };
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
      const interval = session.billingMode === "second" ? SECOND_INTERVAL_MS : INTERVAL_MS;
      const maxUnits = maxUnitsFor(session.billingMode);
      const step = (): void => {
        if (finished || !session || session.stopped) return;
        if (session.delivered >= session.units.length) {
          finish(settleSession(session.id, "completed"));
          return;
        }
        if (session.delivered >= maxUnits) {
          finish(settleSession(session.id, "budget_exhausted"));
          return;
        }
        send(nextChunk(session.id) ?? challenge);
        timer = window.setTimeout(step, interval);
      };
      timer = window.setTimeout(step, session.billingMode === "second" ? 0 : interval);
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

export async function handleApi(url: URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? "GET").toUpperCase();
  const path = url.pathname;

  if (method === "GET" && path === "/api/health") return jsonResponse(health());
  if (method === "GET" && path === "/api/demo") return jsonResponse(demoInfo());
  if (method === "GET" && path === "/api/x402/items") {
    return jsonResponse(paywallInfo(SIMULATED_NOTE));
  }
  if (method === "GET" && path === "/api/x402/item") {
    const itemId = url.searchParams.get("itemId") ?? "";
    const signature = headerValue(init?.headers, "PAYMENT-SIGNATURE");
    return signature
      ? previewItemPurchase(itemId, signature, paywallDeps())
      : previewItemQuote(itemId, paywallDeps());
  }
  if (method === "POST" && path === "/api/demo/item-proof") {
    return previewItemProof(init?.body, paywallDeps());
  }
  if (method === "GET" && path === "/api/x402/wallet") return jsonResponse(wallet.view());
  const merchantResponse = await handleMerchantMock(method, path, init, paywallDeps());
  if (merchantResponse) return merchantResponse;
  const channelResponse = handleChannelApi(method, path, url, channelDeps());
  if (channelResponse) return channelResponse;

  if (method === "GET" && path === "/api/demo/stream") {
    const presetId = url.searchParams.get("presetId") ?? "";
    const modeParam = url.searchParams.get("billingMode") ?? "token";
    if (modeParam !== "token" && modeParam !== "second") {
      return jsonResponse(
        { code: "invalid_billing_mode", message: "Use billingMode=token or billingMode=second." },
        400,
      );
    }
    if (!wallet.canOpen()) {
      return jsonResponse({ code: "cumulative_cap", message: "Agent wallet rolling limit reached." }, 402);
    }
    const challenge = startSession(presetId, modeParam);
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
