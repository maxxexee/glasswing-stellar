/** Orchestrates x402 quotes, agent wallet limits, and metered Stellar stream sessions. */

import { randomUUID } from "node:crypto";

import type { Config } from "../config.js";
import type { DemoGateway } from "../demoService.js";
import type { MeteredStream } from "../demoStream.js";
import { parseUnits } from "../metering.js";
import type { ChallengeEvent, DemoPreset, ReceiptEvent } from "../types.js";
import { ChallengeBook } from "./challenges.js";
import { resolveSpendControls } from "./policy.js";
import {
  decodePaymentHeader,
  encodeHeader,
  openIntentFor,
  sameRequirement,
  verifyOpenIntent,
} from "./protocol.js";
import { JsonSpendStore, MemorySpendStore } from "./spendStore.js";
import {
  GLASSWING_SCHEME,
  SETTLEMENT_MODEL,
  SpendControlError,
  type PaymentRequired,
  type PaymentRequirement,
  type PaymentResource,
  type WalletSummary,
} from "./types.js";
import { AgentWallet, AgentWalletRegistry } from "./wallet.js";
import { toWalletView, type WalletView } from "./walletView.js";

const TESTNET_USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const MAINNET_USDC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const CHALLENGE_TIMEOUT_SECONDS = 300;
const STREAM_SETTLEMENT = "stellar-mpp-channel";

export type X402StreamServiceOptions = {
  now?: () => number;
  newId?: () => string;
  onApproachingLimit?: (spent: bigint, limit: bigint, asset: string, threshold: number) => void;
};

export type StartedStream = {
  challenge: ChallengeEvent;
  stream: MeteredStream;
  walletAddress: string;
  reservationId: string;
};

type ActiveSession = { wallet: AgentWallet; reservationId: string };

function caip2Network(network: Config["STELLAR_NETWORK"]): string {
  if (network === "mainnet") return "stellar:pubnet";
  if (network === "testnet") return "stellar:testnet";
  return "stellar:local";
}

function defaultAsset(network: Config["STELLAR_NETWORK"]): string {
  return network === "mainnet" ? MAINNET_USDC : TESTNET_USDC;
}

export class X402StreamService {
  readonly registry = new AgentWalletRegistry();
  readonly wallet: AgentWallet;
  readonly network: string;
  private readonly demo: DemoGateway;
  private readonly decimals: number;
  private readonly asset: string;
  private readonly priceUsdc: string;
  private readonly budgetUsdc: string;
  private readonly priceUnits: bigint;
  private readonly budgetUnits: bigint;
  private readonly presets = new Map<string, DemoPreset>();
  private readonly challenges: ChallengeBook;
  private readonly active = new Map<string, ActiveSession>();

  constructor(config: Config, demo: DemoGateway, options: X402StreamServiceOptions = {}) {
    this.demo = demo;
    const now = options.now ?? (() => Date.now());
    const newId = options.newId ?? (() => randomUUID());
    this.decimals = config.TOKEN_DECIMALS;
    this.priceUsdc = config.PRICE_PER_TOKEN_USDC;
    this.budgetUsdc = config.DEMO_BUDGET_USDC;
    this.priceUnits = demo.priceUnitsValue;
    this.budgetUnits = demo.budgetUnitsValue;
    this.network = caip2Network(config.STELLAR_NETWORK);
    this.asset = config.TOKEN_CONTRACT ?? defaultAsset(config.STELLAR_NETWORK);
    for (const preset of demo.info().presets) this.presets.set(preset.id, preset);
    this.challenges = new ChallengeBook({ now, newId });
    const controls = resolveSpendControls({
      maxAmountPerPayment: {
        atomic: parseUnits(config.X402_MAX_PER_PAYMENT_USDC ?? this.budgetUsdc, this.decimals),
        asset: this.asset,
      },
      maxCumulativeSpend: { atomic: parseUnits(config.X402_MAX_CUMULATIVE_USDC, this.decimals), asset: this.asset },
      maxCumulativeSpendWindow: config.X402_MAX_CUMULATIVE_WINDOW,
      allowedNetworks: [this.network],
      allowedAssets: [this.asset],
      allowedPayees: [demo.merchantAddress],
      approachingLimitThresholds: [0.8, 0.95],
    });
    const store = config.X402_SPEND_STORE_PATH
      ? new JsonSpendStore(config.X402_SPEND_STORE_PATH)
      : new MemorySpendStore();
    const notify =
      options.onApproachingLimit ??
      ((spent, limit, _asset, threshold) => {
        process.stdout.write(
          `agent wallet ${demo.commitmentPublicKey} at ${Math.round(threshold * 100)}% of limit (${spent}/${limit})\n`,
        );
      });
    this.wallet = new AgentWallet({
      id: `wallet_${demo.commitmentPublicKey.slice(0, 12)}`,
      name: "demo-agent-wallet",
      address: demo.commitmentPublicKey,
      controls,
      trackerOptions: { store, now },
      now,
      onApproachingLimit: notify,
    });
    this.registry.register(this.wallet);
  }

  hasPreset(presetId: string): boolean {
    return this.presets.has(presetId);
  }

  /** Issues a fresh x402 v2 quote for one preset. */
  challenge(presetId: string): PaymentRequired {
    if (!this.hasPreset(presetId)) throw new Error(`Unknown preset ${presetId}`);
    const resource = this.resourceFor(presetId);
    const base = this.baseRequirement(presetId);
    return this.challenges.issue(resource, base, presetId);
  }

  /** Pays and opens a metered session after verifying the x402 payment payload. */
  openPaidStream(presetId: string, paymentHeader: string): StartedStream {
    const payload = decodePaymentHeader(paymentHeader);
    const nonce = payload.payload.nonce;
    const challenge = this.challenges.get(nonce);
    if (!challenge || challenge.presetId !== presetId) {
      throw new SpendControlError("challenge_invalid", "No open quote matches that paymentId.", {
        payer: payload.payload.wallet,
      });
    }
    if (challenge.requirement.extra.paymentId !== nonce) {
      throw new SpendControlError("challenge_invalid", "paymentId does not match the quote.", {
        payer: payload.payload.wallet,
      });
    }
    if (!sameRequirement(payload.accepted, challenge.requirement)) {
      throw new SpendControlError("payment_proof_invalid", "accepted terms do not match the issued quote.", {
        payer: payload.payload.wallet,
      });
    }
    const resourceUrl = challenge.paymentRequired.resource.url;
    if (payload.resource.url !== resourceUrl) {
      throw new SpendControlError("payment_proof_invalid", "resource.url does not match the quote.", {
        payer: payload.payload.wallet,
      });
    }
    const intent = openIntentFor(challenge.requirement, resourceUrl);
    if (!verifyOpenIntent(payload.payload.wallet, intent, payload.payload.signature)) {
      throw new SpendControlError("payment_proof_invalid", "Payment proof signature is invalid.", {
        payer: payload.payload.wallet,
      });
    }
    this.challenges.consume(nonce);
    const wallet = this.registry.require(payload.payload.wallet);
    let reservationId: string;
    try {
      reservationId = wallet.authorizeSession(challenge.requirement).reservationId;
    } catch (error) {
      throw this.withPayer(error, payload.payload.wallet);
    }
    return this.startReserved(presetId, wallet, reservationId);
  }

  /** Trusted demo path. It uses the same wallet limits without an HTTP signature. */
  openDemoStream(presetId: string): StartedStream | null {
    if (!this.hasPreset(presetId)) return null;
    const base = this.baseRequirement(presetId);
    const requirement = this.withoutChallenge(base);
    const wallet = this.wallet;
    let reservationId: string;
    try {
      reservationId = wallet.authorizeSession(requirement).reservationId;
    } catch (error) {
      throw this.withPayer(error, wallet.address);
    }
    return this.startReserved(presetId, wallet, reservationId);
  }

  /** Settles a session and confirms delivered spend once. Safe to call repeatedly. */
  finalize(sessionId: string): ReceiptEvent | null {
    const receipt = this.demo.settle(sessionId);
    if (!receipt) return null;
    const active = this.active.get(sessionId);
    if (!active) return receipt;
    const actual = parseUnits(receipt.receipt.committedUsdc, this.decimals);
    active.wallet.capture(active.reservationId, actual);
    this.active.delete(sessionId);
    return receipt;
  }

  walletSummary(): WalletSummary {
    return this.wallet.summary();
  }

  walletView(): WalletView {
    return toWalletView(this.wallet.summary(), this.decimals);
  }

  /** Encodes a failed payment for the PAYMENT-RESPONSE header. */
  failureHeader(error: SpendControlError): string {
    return encodeHeader({
      success: false,
      errorReason: error.code,
      transaction: "",
      network: this.network,
      payer: error.details.payer ?? "",
    });
  }

  paymentRequiredHeader(paymentRequired: PaymentRequired): string {
    return encodeHeader(paymentRequired);
  }

  private withPayer(error: unknown, payer: string): unknown {
    if (error instanceof SpendControlError) {
      return new SpendControlError(error.code, error.message, { ...error.details, payer });
    }
    return error;
  }

  private resourceFor(presetId: string): PaymentResource {
    const preset = this.presets.get(presetId);
    return {
      url: `/api/x402/stream?presetId=${encodeURIComponent(presetId)}`,
      description: `Per-token streamed answer: ${preset?.label ?? presetId}`,
      mimeType: "text/event-stream",
    };
  }

  private baseRequirement(presetId: string): PaymentRequirement {
    const preset = this.presets.get(presetId);
    return {
      scheme: GLASSWING_SCHEME,
      network: this.network,
      amount: this.budgetUnits.toString(),
      asset: this.asset,
      payTo: this.demo.merchantAddress,
      maxTimeoutSeconds: CHALLENGE_TIMEOUT_SECONDS,
      extra: {
        settlementModel: SETTLEMENT_MODEL,
        settlement: STREAM_SETTLEMENT,
        transport: "sse",
        presetId,
        pricePerTokenUnits: this.priceUnits.toString(),
        pricePerTokenUsdc: this.priceUsdc,
        budgetUsdc: this.budgetUsdc,
        tokenDecimals: this.decimals,
        maxTokens: Number(this.budgetUnits / this.priceUnits),
        totalTokens: preset?.tokens ?? 0,
        channelAddress: this.demo.channelAddress,
        commitmentKey: this.demo.commitmentPublicKey,
      },
    };
  }

  private withoutChallenge(requirement: PaymentRequirement): PaymentRequirement {
    return { ...requirement, extra: { ...requirement.extra } };
  }

  private startReserved(presetId: string, wallet: AgentWallet, reservationId: string): StartedStream {
    const challenge = this.demo.startSession(presetId);
    if (!challenge) {
      wallet.release(reservationId);
      throw new Error(`Unknown preset ${presetId}`);
    }
    this.active.set(challenge.sessionId, { wallet, reservationId });
    return {
      challenge,
      stream: this.streamFor(challenge.sessionId),
      walletAddress: wallet.address,
      reservationId,
    };
  }

  private streamFor(sessionId: string): MeteredStream {
    return {
      sessionId,
      intervalMs: this.demo.tokenIntervalMs,
      nextToken: () => this.demo.nextToken(sessionId),
      onClientGone: () => this.demo.walkAway(sessionId),
      settle: () => this.finalize(sessionId),
    };
  }
}
