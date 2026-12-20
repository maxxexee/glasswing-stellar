import { randomUUID } from "node:crypto";

import { Keypair } from "@stellar/stellar-sdk";

import { buildCommitmentXdr, signCommitment, verifyCommitment } from "./commitment.js";
import type { Config } from "./config.js";
import { SIMULATED_NOTE, deriveAccount, deriveContract, type SessionEntry } from "./demoSupport.js";
import { formatUnits, parseUnits, pricePerTokenUnits } from "./metering.js";
import {
  MeteredSession,
  type CommitmentSigner,
  type SessionSnapshot,
  type TokenGrant,
} from "./meteredSession.js";
import { listPresets, tokensForPreset } from "./scriptedSource.js";
import type { ChannelQuery } from "./store.js";
import type {
  ChallengeEvent,
  ChannelSummary,
  ChannelView,
  DemoInfo,
  Network,
  ReceiptEvent,
  SessionReceipt,
  SessionView,
  StreamRow,
  TokenEvent,
} from "./types.js";

const DEMO_LABEL = "Demo inference channel";
const ROW_LIMIT = 240;
const REFUND_WAITING_LEDGERS = 17_280;
export type DemoGatewayOptions = { now?: () => Date; newId?: () => string };

/**
 * In-memory demo gateway. It signs real chancmmt commitments with a Stellar key
 * and meters real budgets, while the close step stays simulated until the
 * channel contract is deployed. Rows live in memory and reset on restart.
 */
export class DemoGateway implements ChannelQuery {
  readonly channelAddress: string;
  readonly tokenIntervalMs: number;
  private readonly config: Config;
  private readonly network: Network;
  private readonly decimals: number;
  private readonly priceUsdc: string;
  private readonly budgetUsdc: string;
  readonly priceUnitsValue: bigint;
  readonly budgetUnitsValue: bigint;
  private readonly owner: string;
  readonly merchantAddress: string;
  private readonly createdAt: string;
  private readonly commitmentSecret: string;
  readonly commitmentPublicKey: string;
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly rows: StreamRow[] = [];
  private latestSessionId: string | null = null;

  constructor(config: Config, options: DemoGatewayOptions = {}) {
    this.config = config;
    this.network = config.STELLAR_NETWORK;
    this.decimals = config.TOKEN_DECIMALS;
    this.priceUsdc = config.PRICE_PER_TOKEN_USDC;
    this.budgetUsdc = config.DEMO_BUDGET_USDC;
    this.priceUnitsValue = pricePerTokenUnits(this.priceUsdc, this.decimals);
    this.budgetUnitsValue = parseUnits(this.budgetUsdc, this.decimals);
    this.tokenIntervalMs = config.DEMO_TOKEN_INTERVAL_MS;
    this.channelAddress = config.DEMO_CHANNEL_ADDRESS ?? deriveContract(this.network);
    this.owner = deriveAccount("owner");
    this.merchantAddress = deriveAccount("provider");
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => randomUUID());
    this.createdAt = this.now().toISOString();
    this.commitmentSecret = config.DEMO_COMMITMENT_SECRET ?? Keypair.random().secret();
    this.commitmentPublicKey = Keypair.fromSecret(this.commitmentSecret).publicKey();
  }

  info(): DemoInfo {
    return {
      channelAddress: this.channelAddress,
      pricePerTokenUsdc: this.priceUsdc,
      budgetUsdc: this.budgetUsdc,
      tokenIntervalMs: this.tokenIntervalMs,
      presets: listPresets(),
      mode: { tokens: "scripted", settlement: "simulated", note: SIMULATED_NOTE },
    };
  }

  /** Opens a session for a preset and returns the first SSE event, or null for an unknown preset. */
  startSession(presetId: string): ChallengeEvent | null {
    const tokens = tokensForPreset(presetId);
    if (!tokens) return null;
    const id = this.newId();
    const signer = this.signer();
    const engine = new MeteredSession({
      id,
      channelAddress: this.channelAddress,
      network: this.network,
      presetId,
      tokens,
      pricePerTokenUnits: this.priceUnitsValue,
      budgetUnits: this.budgetUnitsValue,
      signer,
      now: this.now,
    });
    this.sessions.set(id, { engine, presetId, createdAt: this.now().toISOString() });
    this.latestSessionId = id;
    return this.challengeEvent(engine);
  }

  /** Signs and records the next token, or returns null when the stream has stopped. */
  nextToken(sessionId: string): TokenEvent | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) return null;
    const grant = entry.engine.nextToken();
    if (!grant) return null;
    this.recordRow(sessionId, grant);
    return this.tokenEvent(entry, grant);
  }

  walkAway(sessionId: string): void {
    this.sessions.get(sessionId)?.engine.walkAway();
  }

  /** Closes a session in simulated mode with its latest commitment. Idempotent. */
  settle(sessionId: string): ReceiptEvent | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) return null;
    const snapshot = entry.engine.settle({
      txHash: null,
      ledger: null,
      closeEffectiveAtLedger: null,
      note: SIMULATED_NOTE,
    });
    return { type: "receipt", receipt: this.toReceipt(entry, snapshot) };
  }

  sessionView(sessionId: string): SessionView | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) return null;
    return this.toView(entry, entry.engine.snapshot());
  }

  async list(): Promise<ChannelSummary[]> {
    return [
      {
        address: this.channelAddress,
        label: DEMO_LABEL,
        merchant: this.merchantAddress,
        status: "open",
        createdAt: this.createdAt,
      },
    ];
  }

  async get(address: string): Promise<ChannelView | null> {
    if (address !== this.channelAddress) return null;
    const latest = this.latestSnapshot();
    const committed = latest?.committedUnits ?? 0n;
    const tokens = latest?.tokensDelivered ?? 0;
    const withdrawn = latest?.phase === "settled" ? committed : 0n;
    return {
      address: this.channelAddress,
      label: DEMO_LABEL,
      network: this.network,
      status: "open",
      explorerUrl: null,
      owner: this.owner,
      merchant: this.merchantAddress,
      budgetUsdc: this.budgetUsdc,
      committedUsdc: formatUnits(committed, this.decimals),
      withdrawnUsdc: formatUnits(withdrawn, this.decimals),
      leftUsdc: formatUnits(this.budgetUnitsValue - committed, this.decimals),
      tokens,
      policy: {
        sessionBudgetUsdc: this.budgetUsdc,
        pricePerTokenUsdc: this.priceUsdc,
        payee: this.merchantAddress,
        refundWaitingLedgers: REFUND_WAITING_LEDGERS,
        commitmentKey: this.commitmentPublicKey,
      },
    };
  }

  async streams(address: string, limit: number): Promise<StreamRow[]> {
    if (address !== this.channelAddress) return [];
    return this.rows.slice(-limit).reverse();
  }

  private signer(): CommitmentSigner {
    return (amountUnits) => {
      const payload = buildCommitmentXdr({
        channel: this.channelAddress,
        amount: amountUnits,
        network: this.network,
      });
      const signature = signCommitment(this.commitmentSecret, payload);
      if (!verifyCommitment(this.commitmentPublicKey, payload, signature)) {
        throw new Error("Generated commitment failed local verification.");
      }
      return { amountUnits, signature };
    };
  }

  private latestSnapshot(): SessionSnapshot | null {
    if (this.latestSessionId === null) return null;
    return this.sessions.get(this.latestSessionId)?.engine.snapshot() ?? null;
  }

  private recordRow(sessionId: string, grant: TokenGrant): void {
    this.rows.push({
      id: `${sessionId}:${grant.index}`,
      sessionId,
      tokenIndex: grant.index,
      tokens: grant.index,
      cumulativeUsdc: formatUnits(grant.committedUnits, this.decimals),
      signature: grant.commitment.signature,
      createdAt: this.now().toISOString(),
    });
    if (this.rows.length > ROW_LIMIT) this.rows.splice(0, this.rows.length - ROW_LIMIT);
  }

  private challengeEvent(engine: MeteredSession): ChallengeEvent {
    const snapshot = engine.snapshot();
    return {
      type: "challenge",
      sessionId: snapshot.id,
      channelAddress: snapshot.channelAddress,
      network: snapshot.network,
      protocol: "mpp",
      scheme: "channel",
      asset: this.config.TOKEN_CODE,
      pricePerTokenUsdc: this.priceUsdc,
      pricePerTokenUnits: this.priceUnitsValue.toString(),
      budgetUsdc: this.budgetUsdc,
      budgetUnits: this.budgetUnitsValue.toString(),
      maxTokens: engine.maxTokens,
      totalTokens: snapshot.totalTokens,
      commitmentKey: this.commitmentPublicKey,
      initialCommitment: this.commitmentView(snapshot),
    };
  }

  private tokenEvent(entry: SessionEntry, grant: TokenGrant): TokenEvent {
    const snapshot = entry.engine.snapshot();
    return {
      type: "token",
      sessionId: snapshot.id,
      index: grant.index,
      text: grant.text,
      totalTokens: grant.totalTokens,
      tokensDelivered: snapshot.tokensDelivered,
      commitment: { amountUnits: grant.commitment.amountUnits.toString(), signature: grant.commitment.signature },
      committedUsdc: formatUnits(grant.committedUnits, this.decimals),
      leftUsdc: formatUnits(grant.leftUnits, this.decimals),
      budgetUsdc: this.budgetUsdc,
    };
  }

  private toReceipt(entry: SessionEntry, snapshot: SessionSnapshot): SessionReceipt {
    const view = this.toView(entry, snapshot);
    if (view.outcome === null || view.settlement === null || view.endedAt === null) {
      throw new Error("settled session is missing outcome, settlement, or end time");
    }
    const { outcome, settlement, endedAt, ...rest } = view;
    return { ...rest, outcome, settlement, endedAt };
  }

  private toView(entry: SessionEntry, snapshot: SessionSnapshot): SessionView {
    return {
      id: snapshot.id,
      channelAddress: snapshot.channelAddress,
      network: snapshot.network,
      presetId: entry.presetId,
      phase: snapshot.phase,
      outcome: snapshot.outcome,
      tokensDelivered: snapshot.tokensDelivered,
      totalTokens: snapshot.totalTokens,
      committedUsdc: formatUnits(snapshot.committedUnits, this.decimals),
      budgetUsdc: this.budgetUsdc,
      leftUsdc: formatUnits(snapshot.budgetUnits - snapshot.committedUnits, this.decimals),
      pricePerTokenUsdc: this.priceUsdc,
      latestCommitment: this.commitmentView(snapshot),
      settlement: snapshot.settlement ? { ...snapshot.settlement } : null,
      startedAt: snapshot.startedAt,
      endedAt: snapshot.endedAt,
    };
  }

  private commitmentView(snapshot: SessionSnapshot): { amountUnits: string; signature: string } {
    return {
      amountUnits: snapshot.latestCommitment.amountUnits.toString(),
      signature: snapshot.latestCommitment.signature,
    };
  }
}
