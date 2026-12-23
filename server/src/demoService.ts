import { randomUUID } from "node:crypto";

import { Keypair } from "@stellar/stellar-sdk";

import { channelSettlerFromConfig, type ChannelSettler } from "./channelSettle.js";
import { buildCommitmentXdr, signCommitment, verifyCommitment } from "./commitment.js";
import type { Config } from "./config.js";
import {
  ONCHAIN_NOTE,
  SIMULATED_NOTE,
  deriveAccount,
  deriveContract,
  explorerContractUrl,
  type SessionEntry,
} from "./demoSupport.js";
import { ActivityLog } from "./activityLog.js";
import {
  challengeEvent,
  secondTickEvent,
  toReceipt,
  toView,
  tokenEvent,
  type DemoEventContext,
} from "./demoEvents.js";
import { settleItemSale, type ItemSale, type ItemSaleInput } from "./itemSale.js";
import { formatUnits, parseUnits, pricePerSecondUnits, pricePerTokenUnits } from "./metering.js";
import {
  MeteredSession,
  type CommitmentSigner,
  type SessionSnapshot,
} from "./meteredSession.js";
import { modelConfigFromConfig, modelTokens, type ModelConfig } from "./modelSource.js";
import { chunkTokens, listPresets, promptForPreset, tokensForPreset } from "./scriptedSource.js";
import {
  JsonSessionStore,
  rememberView,
  type SessionState,
  type SessionStore,
} from "./sessionStore.js";
import type { ChannelQuery } from "./store.js";
import { signItemIntent, type ItemIntent } from "./x402/itemIntent.js";
import type {
  BillingMode,
  ChallengeEvent,
  ChannelSummary,
  ChannelView,
  DemoInfo,
  MeteredChunkEvent,
  Network,
  ReceiptEvent,
  SessionReceipt,
  SessionView,
  StreamRow,
} from "./types.js";

const DEMO_LABEL = "Demo inference channel";
const REFUND_WAITING_LEDGERS = 17_280;

type SettlementMode = "simulated" | "onchain";

export type DemoGatewayOptions = {
  now?: () => Date;
  newId?: () => string;
  /** Injected on-chain settler. When set, every close claims the contract. */
  settler?: ChannelSettler;
};

export class ChannelBusyError extends Error {
  constructor(message = "A stream is already running on this channel. Wait for it to settle.") {
    super(message);
  }
}

/**
 * In-memory gateway. It signs real chancmmt commitments with a Stellar key and
 * settles each session's latest commitment on chain when a settler is configured.
 * Commitments are channel-wide cumulative, so one channel serves many sessions.
 */
export class DemoGateway implements ChannelQuery {
  readonly channelAddress: string;
  readonly tokenIntervalMs: number;
  readonly secondIntervalMs: number;
  readonly wordsPerSecond: number;
  readonly heartbeatTimeoutMs: number;
  private readonly network: Network;
  private readonly decimals: number;
  private readonly priceUsdc: string;
  private readonly priceSecondUsdc: string;
  private readonly priceItemUsdc: string;
  private readonly budgetUsdc: string;
  readonly priceUnitsValue: bigint;
  readonly priceSecondUnitsValue: bigint;
  readonly budgetUnitsValue: bigint;
  private readonly owner: string;
  readonly merchantAddress: string;
  private readonly createdAt: string;
  private readonly commitmentSecret: string;
  readonly commitmentPublicKey: string;
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly settler: ChannelSettler | null;
  readonly settlementMode: SettlementMode;
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly receipts = new Map<string, SessionReceipt>();
  private readonly pendingSettlements = new Map<string, Promise<SessionReceipt>>();
  private readonly settledViews = new Map<string, SessionView>();
  private readonly activity: ActivityLog;
  private readonly events: DemoEventContext;
  private readonly model: ModelConfig | null;
  private readonly stateStore: SessionStore | null;
  private latestSessionId: string | null = null;
  private activeSessionId: string | null = null;
  private itemInFlight = false;
  private startingSession = false;
  /** Channel-wide cumulative amount already signed across settled and live sessions. */
  private channelCommittedUnits = 0n;
  private channelBaseSynced = false;

  constructor(config: Config, options: DemoGatewayOptions = {}) {
    this.network = config.STELLAR_NETWORK;
    this.decimals = config.TOKEN_DECIMALS;
    this.priceUsdc = config.PRICE_PER_TOKEN_USDC;
    this.priceSecondUsdc = config.PRICE_PER_SECOND_USDC;
    this.priceItemUsdc = config.PRICE_PER_ITEM_USDC;
    this.budgetUsdc = config.DEMO_BUDGET_USDC;
    this.priceUnitsValue = pricePerTokenUnits(this.priceUsdc, this.decimals);
    this.priceSecondUnitsValue = pricePerSecondUnits(this.priceSecondUsdc, this.decimals);
    this.budgetUnitsValue = parseUnits(this.budgetUsdc, this.decimals);
    this.tokenIntervalMs = config.DEMO_TOKEN_INTERVAL_MS;
    this.secondIntervalMs = config.DEMO_SECOND_INTERVAL_MS;
    this.wordsPerSecond = config.DEMO_WORDS_PER_SECOND;
    this.heartbeatTimeoutMs = config.DEMO_HEARTBEAT_TIMEOUT_MS;
    this.channelAddress =
      config.CHANNEL_CONTRACT ?? config.DEMO_CHANNEL_ADDRESS ?? deriveContract(this.network);
    this.owner = config.OWNER_ADDRESS ?? deriveAccount("owner");
    this.merchantAddress = config.MERCHANT_ADDRESS ?? deriveAccount("provider");
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => randomUUID());
    this.createdAt = this.now().toISOString();
    this.commitmentSecret = config.DEMO_COMMITMENT_SECRET ?? Keypair.random().secret();
    this.commitmentPublicKey = Keypair.fromSecret(this.commitmentSecret).publicKey();
    this.settler = options.settler ?? channelSettlerFromConfig(config);
    this.settlementMode = this.settler ? "onchain" : "simulated";
    this.model = modelConfigFromConfig(config);
    this.stateStore = config.DEMO_STATE_PATH ? new JsonSessionStore(config.DEMO_STATE_PATH) : null;
    const loaded = this.stateStore?.load() ?? null;
    const state = loaded?.channelAddress === this.channelAddress ? loaded : null;
    this.activity = new ActivityLog(this.decimals, this.now, state?.rows);
    this.events = {
      network: this.network,
      channelAddress: this.channelAddress,
      commitmentPublicKey: this.commitmentPublicKey,
      tokenCode: config.TOKEN_CODE,
      budgetUsdc: this.budgetUsdc,
      decimals: this.decimals,
      priceUsdc: this.priceUsdc,
      priceSecondUsdc: this.priceSecondUsdc,
      priceUnitsValue: this.priceUnitsValue,
      priceSecondUnitsValue: this.priceSecondUnitsValue,
      budgetUnitsValue: this.budgetUnitsValue,
      wordsPerSecond: this.wordsPerSecond,
    };
    if (state) this.restore(state);
  }

  info(): DemoInfo {
    return {
      channelAddress: this.channelAddress,
      pricePerTokenUsdc: this.priceUsdc,
      pricePerSecondUsdc: this.priceSecondUsdc,
      budgetUsdc: this.budgetUsdc,
      tokenIntervalMs: this.tokenIntervalMs,
      secondIntervalMs: this.secondIntervalMs,
      wordsPerSecond: this.wordsPerSecond,
      presets: listPresets(this.wordsPerSecond),
      mode: {
        tokens: this.model ? "model" : "scripted",
        settlement: this.settlementMode,
        note: this.settlementMode === "onchain" ? ONCHAIN_NOTE : SIMULATED_NOTE,
      },
    };
  }

  intervalFor(billingMode: BillingMode): number {
    return billingMode === "second" ? this.secondIntervalMs : this.tokenIntervalMs;
  }

  /** Opens a session for a preset and billing mode. Returns null for an unknown preset. */
  async startSession(
    presetId: string,
    billingMode: BillingMode = "token",
    options: { requireHeartbeat?: boolean } = {},
  ): Promise<ChallengeEvent | null> {
    if (!promptForPreset(presetId)) return null;
    if (this.activeSessionId !== null) throw new ChannelBusyError();
    if (this.itemInFlight || this.startingSession) {
      throw new ChannelBusyError("Another payment is settling on this channel. Wait for it to finish.");
    }
    this.startingSession = true;
    let units: string[] | null;
    try {
      await this.syncChannelBase();
      units = await this.resolveUnits(presetId, billingMode);
    } finally {
      this.startingSession = false;
    }
    const id = this.newId();
    const signer = this.signer();
    const pricePerUnitUnits =
      billingMode === "second" ? this.priceSecondUnitsValue : this.priceUnitsValue;
    const engine = new MeteredSession({
      id,
      channelAddress: this.channelAddress,
      network: this.network,
      presetId,
      billingMode,
      units,
      pricePerUnitUnits,
      budgetUnits: this.budgetUnitsValue,
      baseUnits: this.channelCommittedUnits,
      signer,
      now: this.now,
    });
    const heartbeatRequired = options.requireHeartbeat === true;
    this.sessions.set(id, {
      engine,
      presetId,
      billingMode,
      createdAt: this.now().toISOString(),
      heartbeatRequired,
      heartbeatDeadline: heartbeatRequired ? this.now().getTime() + this.heartbeatTimeoutMs : null,
    });
    this.activeSessionId = id;
    this.latestSessionId = id;
    return challengeEvent(this.events, engine);
  }

  /** Output units from the live model adapter when configured, else the scripted presets. */
  private async resolveUnits(presetId: string, billingMode: BillingMode): Promise<string[]> {
    const prompt = promptForPreset(presetId) ?? "";
    const words = this.model
      ? await modelTokens(this.model, prompt)
      : (tokensForPreset(presetId) ?? []);
    return billingMode === "second" ? chunkTokens(words, this.wordsPerSecond) : words;
  }

  /** Signs and records the next token or second, or returns null when the stream stopped. */
  nextChunk(sessionId: string): MeteredChunkEvent | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) return null;
    if (this.heartbeatExpired(entry)) {
      entry.engine.walkAway();
      return null;
    }
    const grant = entry.engine.nextUnit();
    if (!grant) return null;
    this.channelCommittedUnits = grant.commitment.amountUnits;
    this.activity.recordUnit(sessionId, entry.billingMode, grant);
    return entry.billingMode === "second"
      ? secondTickEvent(this.events, entry, grant)
      : tokenEvent(this.events, entry, grant);
  }

  walkAway(sessionId: string): void {
    this.sessions.get(sessionId)?.engine.walkAway();
  }

  /** Extends a heartbeat-gated stream's deadline. Returns false for unknown or settled sessions. */
  heartbeat(sessionId: string): boolean {
    const entry = this.sessions.get(sessionId);
    if (!entry || !entry.heartbeatRequired) return false;
    if (entry.engine.snapshot().phase !== "streaming") return false;
    entry.heartbeatDeadline = this.now().getTime() + this.heartbeatTimeoutMs;
    return true;
  }

  private heartbeatExpired(entry: SessionEntry): boolean {
    return (
      entry.heartbeatRequired &&
      entry.heartbeatDeadline !== null &&
      this.now().getTime() > entry.heartbeatDeadline
    );
  }

  /** Reads the on-chain withdrawn total once so a gateway restart keeps claims cumulative. */
  private async syncChannelBase(): Promise<void> {
    if (!this.settler || this.channelBaseSynced) return;
    const withdrawn = await this.settler.withdrawn(this.channelAddress);
    if (withdrawn > this.channelCommittedUnits) this.channelCommittedUnits = withdrawn;
    this.channelBaseSynced = true;
  }

  /**
   * Closes a session with its latest cumulative commitment. When an on-chain
   * settler is configured, the commitment is claimed on the channel contract
   * once and the transaction hash goes into the receipt. Idempotent.
   */
  async settle(sessionId: string): Promise<ReceiptEvent | null> {
    const entry = this.sessions.get(sessionId);
    const stored = this.receipts.get(sessionId);
    if (!entry) return stored ? { type: "receipt", receipt: { ...stored } } : null;
    const receipt = stored ?? (await this.settleOnce(sessionId, entry));
    return { type: "receipt", receipt: { ...receipt } };
  }

  private settleOnce(sessionId: string, entry: SessionEntry): Promise<SessionReceipt> {
    const pending = this.pendingSettlements.get(sessionId);
    if (pending) return pending;
    const promise = this.claimAndClose(sessionId, entry);
    this.pendingSettlements.set(sessionId, promise);
    return promise.finally(() => this.pendingSettlements.delete(sessionId));
  }

  private async claimAndClose(sessionId: string, entry: SessionEntry): Promise<SessionReceipt> {
    const snapshot = entry.engine.snapshot();
    const claim = this.settler
      ? await this.settler.claim({
          channel: this.channelAddress,
          amount: snapshot.latestCommitment.amountUnits,
          signature: snapshot.latestCommitment.signature,
        })
      : null;
    const settled = entry.engine.settle({
      txHash: claim?.txHash ?? null,
      ledger: null,
      closeEffectiveAtLedger: null,
      note: claim ? ONCHAIN_NOTE : SIMULATED_NOTE,
    });
    const receipt = toReceipt(this.events, entry, settled);
    this.receipts.set(sessionId, receipt);
    rememberView(this.settledViews, sessionId, toView(this.events, entry, settled));
    if (this.activeSessionId === sessionId) this.activeSessionId = null;
    this.persist();
    return { ...receipt };
  }

  sessionView(sessionId: string): SessionView | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) return this.settledViews.get(sessionId) ?? null;
    return toView(this.events, entry, entry.engine.snapshot());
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
    const settled = this.latestSettledView();
    const committed = latest
      ? latest.committedUnits
      : settled
        ? parseUnits(settled.committedUsdc, this.decimals)
        : 0n;
    const withdrawn = latest
      ? latest.phase === "settled"
        ? committed
        : 0n
      : settled
        ? committed
        : 0n;
    const left = this.budgetUnitsValue > committed ? this.budgetUnitsValue - committed : 0n;
    const billingMode = latest?.billingMode ?? settled?.billingMode ?? "token";
    const units = latest
      ? latest.unitsDelivered
      : settled
        ? settled.billingMode === "second"
          ? settled.secondsDelivered
          : settled.tokensDelivered
        : 0;
    return {
      address: this.channelAddress,
      label: DEMO_LABEL,
      network: this.network,
      status: "open",
      explorerUrl: this.explorerUrl(),
      owner: this.owner,
      merchant: this.merchantAddress,
      budgetUsdc: this.budgetUsdc,
      committedUsdc: formatUnits(committed, this.decimals),
      withdrawnUsdc: formatUnits(withdrawn, this.decimals),
      leftUsdc: formatUnits(left, this.decimals),
      billingMode,
      units,
      policy: {
        sessionBudgetUsdc: this.budgetUsdc,
        pricePerTokenUsdc: this.priceUsdc,
        pricePerSecondUsdc: this.priceSecondUsdc,
        pricePerItemUsdc: this.priceItemUsdc,
        payee: this.merchantAddress,
        refundWaitingLedgers: REFUND_WAITING_LEDGERS,
        commitmentKey: this.commitmentPublicKey,
      },
    };
  }

  async streams(address: string, limit: number): Promise<StreamRow[]> {
    if (address !== this.channelAddress) return [];
    return this.activity.recent(limit);
  }

  /**
   * Signs the cumulative channel amount for one fixed price item purchase and
   * claims it on chain when a settler is configured. A live stream and an item
   * purchase cannot share the channel, so either one in flight rejects the call.
   */
  /** Signs one fixed price item open intent with the demo agent wallet key. */
  signItemOpen(intent: ItemIntent): string {
    return signItemIntent(this.commitmentSecret, intent);
  }

  async settleItem(input: ItemSaleInput): Promise<ItemSale> {
    if (this.activeSessionId !== null || this.startingSession) throw new ChannelBusyError();
    if (this.itemInFlight) {
      throw new ChannelBusyError("An item purchase is already settling. Wait for it to finish.");
    }
    this.itemInFlight = true;
    try {
      await this.syncChannelBase();
      const sale = await settleItemSale(
        {
          channelAddress: this.channelAddress,
          settler: this.settler,
          committedUnits: this.channelCommittedUnits,
          signer: this.signer(),
        },
        input,
      );
      this.channelCommittedUnits = sale.amountUnits;
      this.activity.recordItem(input, sale);
      this.persist();
      return sale;
    } finally {
      this.itemInFlight = false;
    }
  }

  /** Restores settled views, receipts, rows, and the settled channel total after a restart. */
  private restore(state: SessionState): void {
    this.channelCommittedUnits = state.channelCommittedUnits;
    for (const view of state.views) this.settledViews.set(view.id, view);
    for (const receipt of state.receipts) this.receipts.set(receipt.id, receipt);
  }

  /** Writes settled views, receipts, activity rows, and the channel total to the state file. */
  private persist(): void {
    if (!this.stateStore) return;
    this.stateStore.save({
      channelAddress: this.channelAddress,
      channelCommittedUnits: this.channelCommittedUnits,
      views: [...this.settledViews.values()],
      receipts: [...this.receipts.values()],
      rows: this.activity.snapshot(),
    });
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

  private explorerUrl(): string | null {
    if (this.settlementMode !== "onchain") return null;
    return explorerContractUrl(this.network, this.channelAddress);
  }

  private latestSnapshot(): SessionSnapshot | null {
    if (this.latestSessionId === null) return null;
    return this.sessions.get(this.latestSessionId)?.engine.snapshot() ?? null;
  }

  private latestSettledView(): SessionView | null {
    let latest: SessionView | null = null;
    for (const view of this.settledViews.values()) latest = view;
    return latest;
  }
}
