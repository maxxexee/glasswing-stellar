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
import { formatUnits, parseUnits, pricePerSecondUnits, pricePerTokenUnits } from "./metering.js";
import {
  MeteredSession,
  type CommitmentSigner,
  type SessionSnapshot,
  type UnitGrant,
} from "./meteredSession.js";
import { chunksForPreset, listPresets, tokensForPreset } from "./scriptedSource.js";
import type { ChannelQuery } from "./store.js";
import type {
  BillingMode,
  ChallengeEvent,
  ChannelSummary,
  ChannelView,
  CommitmentView,
  DemoInfo,
  MeteredChunkEvent,
  Network,
  ReceiptEvent,
  SessionReceipt,
  SessionView,
  StreamRow,
  TokenEvent,
  SecondTickEvent,
} from "./types.js";

const DEMO_LABEL = "Demo inference channel";
const ROW_LIMIT = 240;
const REFUND_WAITING_LEDGERS = 17_280;

type SettlementMode = "simulated" | "onchain";

export type DemoGatewayOptions = {
  now?: () => Date;
  newId?: () => string;
  /** Injected on-chain settler. When set, every close claims the contract. */
  settler?: ChannelSettler;
};

export class ChannelBusyError extends Error {
  constructor() {
    super("A stream is already running on this channel. Wait for it to settle.");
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
  private readonly config: Config;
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
  private readonly rows: StreamRow[] = [];
  private latestSessionId: string | null = null;
  private activeSessionId: string | null = null;
  /** Channel-wide cumulative amount already signed across settled and live sessions. */
  private channelCommittedUnits = 0n;
  private channelBaseSynced = false;

  constructor(config: Config, options: DemoGatewayOptions = {}) {
    this.config = config;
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
        tokens: "scripted",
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
  ): Promise<ChallengeEvent | null> {
    const units =
      billingMode === "second"
        ? chunksForPreset(presetId, this.wordsPerSecond)
        : tokensForPreset(presetId);
    if (!units) return null;
    if (this.activeSessionId !== null) throw new ChannelBusyError();
    await this.syncChannelBase();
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
    this.sessions.set(id, {
      engine,
      presetId,
      billingMode,
      createdAt: this.now().toISOString(),
    });
    this.activeSessionId = id;
    this.latestSessionId = id;
    return this.challengeEvent(engine);
  }

  /** Signs and records the next token or second, or returns null when the stream stopped. */
  nextChunk(sessionId: string): MeteredChunkEvent | null {
    const entry = this.sessions.get(sessionId);
    if (!entry) return null;
    const grant = entry.engine.nextUnit();
    if (!grant) return null;
    this.channelCommittedUnits = grant.commitment.amountUnits;
    this.recordRow(sessionId, entry.billingMode, grant);
    return entry.billingMode === "second"
      ? this.secondTickEvent(entry, grant)
      : this.tokenEvent(entry, grant);
  }

  walkAway(sessionId: string): void {
    this.sessions.get(sessionId)?.engine.walkAway();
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
    if (!entry) return null;
    const receipt = this.receipts.get(sessionId) ?? (await this.settleOnce(sessionId, entry));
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
    const receipt = this.toReceipt(entry, settled);
    this.receipts.set(sessionId, receipt);
    if (this.activeSessionId === sessionId) this.activeSessionId = null;
    return { ...receipt };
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
    const withdrawn = latest?.phase === "settled" ? committed : 0n;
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
      leftUsdc: formatUnits(this.budgetUnitsValue - committed, this.decimals),
      billingMode: latest?.billingMode ?? "token",
      units: latest?.unitsDelivered ?? 0,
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
    return this.rows.slice(-limit).reverse();
  }

  /** Signs one cumulative commitment for a fixed price item purchase. */
  signPayment(amountUnits: bigint): CommitmentView {
    const signed = this.signer()(amountUnits);
    return { amountUnits: signed.amountUnits.toString(), signature: signed.signature };
  }

  /** Records a one-shot item purchase as channel payment activity. */
  recordItemSale(input: {
    paymentId: string;
    itemId: string;
    amountUnits: bigint;
    signature: string;
  }): void {
    this.rows.push({
      id: `item:${input.paymentId}`,
      sessionId: input.paymentId,
      billingMode: "item",
      unitIndex: 1,
      units: 1,
      itemId: input.itemId,
      cumulativeUsdc: formatUnits(input.amountUnits, this.decimals),
      signature: input.signature,
      createdAt: this.now().toISOString(),
    });
    if (this.rows.length > ROW_LIMIT) this.rows.splice(0, this.rows.length - ROW_LIMIT);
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

  private recordRow(sessionId: string, billingMode: BillingMode, grant: UnitGrant): void {
    this.rows.push({
      id: `${sessionId}:${grant.index}`,
      sessionId,
      billingMode,
      unitIndex: grant.index,
      units: grant.index,
      cumulativeUsdc: formatUnits(grant.committedUnits, this.decimals),
      signature: grant.commitment.signature,
      createdAt: this.now().toISOString(),
    });
    if (this.rows.length > ROW_LIMIT) this.rows.splice(0, this.rows.length - ROW_LIMIT);
  }

  private challengeEvent(engine: MeteredSession): ChallengeEvent {
    const snapshot = engine.snapshot();
    const base = {
      type: "challenge" as const,
      sessionId: snapshot.id,
      channelAddress: snapshot.channelAddress,
      network: snapshot.network,
      protocol: "mpp" as const,
      scheme: "channel" as const,
      asset: this.config.TOKEN_CODE,
      budgetUsdc: this.budgetUsdc,
      budgetUnits: this.budgetUnitsValue.toString(),
      commitmentKey: this.commitmentPublicKey,
      initialCommitment: this.commitmentView(snapshot),
    };
    if (snapshot.billingMode === "second") {
      return {
        ...base,
        billingMode: "second",
        pricePerSecondUsdc: this.priceSecondUsdc,
        pricePerSecondUnits: this.priceSecondUnitsValue.toString(),
        maxSeconds: engine.maxUnits,
        totalSeconds: snapshot.totalUnits,
        wordsPerSecond: this.wordsPerSecond,
      };
    }
    return {
      ...base,
      billingMode: "token",
      pricePerTokenUsdc: this.priceUsdc,
      pricePerTokenUnits: this.priceUnitsValue.toString(),
      maxTokens: engine.maxUnits,
      totalTokens: snapshot.totalUnits,
    };
  }

  private tokenEvent(entry: SessionEntry, grant: UnitGrant): TokenEvent {
    const snapshot = entry.engine.snapshot();
    return {
      type: "token",
      billingMode: "token",
      sessionId: snapshot.id,
      index: grant.index,
      text: grant.text,
      totalTokens: grant.totalUnits,
      tokensDelivered: snapshot.unitsDelivered,
      commitment: { amountUnits: grant.commitment.amountUnits.toString(), signature: grant.commitment.signature },
      committedUsdc: formatUnits(grant.committedUnits, this.decimals),
      leftUsdc: formatUnits(grant.leftUnits, this.decimals),
      budgetUsdc: this.budgetUsdc,
    };
  }

  private secondTickEvent(entry: SessionEntry, grant: UnitGrant): SecondTickEvent {
    const snapshot = entry.engine.snapshot();
    return {
      type: "tick",
      billingMode: "second",
      sessionId: snapshot.id,
      index: grant.index,
      text: grant.text,
      totalSeconds: grant.totalUnits,
      secondsDelivered: snapshot.unitsDelivered,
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
    const base = {
      id: snapshot.id,
      channelAddress: snapshot.channelAddress,
      network: snapshot.network,
      presetId: entry.presetId,
      phase: snapshot.phase,
      outcome: snapshot.outcome,
      committedUsdc: formatUnits(snapshot.committedUnits, this.decimals),
      budgetUsdc: this.budgetUsdc,
      leftUsdc: formatUnits(snapshot.budgetUnits - snapshot.committedUnits, this.decimals),
      latestCommitment: this.commitmentView(snapshot),
      settlement: snapshot.settlement ? { ...snapshot.settlement } : null,
      startedAt: snapshot.startedAt,
      endedAt: snapshot.endedAt,
    };
    if (snapshot.billingMode === "second") {
      return {
        ...base,
        billingMode: "second",
        secondsDelivered: snapshot.unitsDelivered,
        totalSeconds: snapshot.totalUnits,
        pricePerSecondUsdc: this.priceSecondUsdc,
      };
    }
    return {
      ...base,
      billingMode: "token",
      tokensDelivered: snapshot.unitsDelivered,
      totalTokens: snapshot.totalUnits,
      pricePerTokenUsdc: this.priceUsdc,
    };
  }

  private commitmentView(snapshot: SessionSnapshot): { amountUnits: string; signature: string } {
    return {
      amountUnits: snapshot.latestCommitment.amountUnits.toString(),
      signature: snapshot.latestCommitment.signature,
    };
  }
}
