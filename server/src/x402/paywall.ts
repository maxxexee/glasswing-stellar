/** Fixed price x402 paywall: one quote, one signed proof, one delivered item. */

import { randomUUID } from "node:crypto";

import type { DemoGateway } from "../demoService.js";
import { ONCHAIN_NOTE, SIMULATED_NOTE } from "../demoSupport.js";
import type { ItemSale } from "../itemSale.js";
import { pricePerItemUnits } from "../metering.js";
import { PAYWALL_ITEMS, type PaywallItem } from "../paywallCatalog.js";
import type {
  Network,
  PaywallInfo,
  PaywallItemInfo,
  PaywallPurchase,
  PaywallReceipt,
} from "../types.js";
import { ChallengeBook } from "./challenges.js";
import { itemIntentFor, verifyItemIntent, type ItemIntent } from "./itemIntent.js";
import { decodePaymentHeader, encodeHeader, sameRequirement } from "./protocol.js";
import {
  GLASSWING_SCHEME,
  SETTLEMENT_MODEL,
  SpendControlError,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
  type PaymentRequirement,
  type PaymentResource,
} from "./types.js";
import { AgentWallet, AgentWalletRegistry } from "./wallet.js";

const CHALLENGE_TIMEOUT_SECONDS = 300;
const ITEM_SETTLEMENT = "stellar-mpp-channel";

export type PaywallOptions = {
  demo: DemoGateway;
  registry: AgentWalletRegistry;
  wallet: AgentWallet;
  challenges: ChallengeBook;
  network: string;
  networkName: Network;
  asset: string;
  decimals: number;
  priceUsdc: string;
  now: () => number;
  signItemIntent: (intent: ItemIntent) => string;
};

export class Paywall {
  private readonly items = new Map<string, PaywallItem>();
  private readonly demo: DemoGateway;
  private readonly registry: AgentWalletRegistry;
  private readonly wallet: AgentWallet;
  private readonly challenges: ChallengeBook;
  private readonly network: string;
  private readonly networkName: Network;
  private readonly asset: string;
  private readonly decimals: number;
  private readonly priceUsdc: string;
  private readonly priceUnits: bigint;
  private readonly now: () => number;
  private readonly signItemIntent: (intent: ItemIntent) => string;

  constructor(options: PaywallOptions) {
    this.demo = options.demo;
    this.registry = options.registry;
    this.wallet = options.wallet;
    this.challenges = options.challenges;
    this.network = options.network;
    this.networkName = options.networkName;
    this.asset = options.asset;
    this.decimals = options.decimals;
    this.priceUsdc = options.priceUsdc;
    this.priceUnits = pricePerItemUnits(options.priceUsdc, options.decimals);
    this.now = options.now;
    this.signItemIntent = options.signItemIntent;
    for (const item of PAYWALL_ITEMS) this.items.set(item.id, item);
  }

  hasItem(itemId: string): boolean {
    return this.items.has(itemId);
  }

  /** Public catalog and honest demo mode flags. */
  info(): PaywallInfo {
    const settlement = this.demo.settlementMode;
    return {
      items: [...this.items.values()].map((item) => this.itemInfo(item)),
      mode: {
        content: "pre-made",
        settlement,
        note: settlement === "onchain" ? ONCHAIN_NOTE : SIMULATED_NOTE,
      },
    };
  }

  /** Issues a fresh x402 v2 quote at the fixed item price. */
  challenge(itemId: string): PaymentRequired {
    const item = this.requireItem(itemId);
    return this.challenges.issue(this.resourceFor(item), this.requirementFor(item), {
      kind: "item",
      itemId: item.id,
    });
  }

  /** Verifies a paid request, settles once on the channel, charges the wallet, and returns the item. */
  async buy(itemId: string, paymentHeader: string): Promise<PaywallPurchase> {
    const item = this.requireItem(itemId);
    const payload = decodePaymentHeader(paymentHeader);
    const nonce = payload.payload.nonce;
    const payer = payload.payload.wallet;
    const challenge = this.challenges.get(nonce);
    if (!challenge || challenge.scope.kind !== "item" || challenge.scope.itemId !== item.id) {
      throw new SpendControlError("challenge_invalid", "No open quote matches that paymentId.", {
        payer,
      });
    }
    if (challenge.requirement.extra.paymentId !== nonce) {
      throw new SpendControlError("challenge_invalid", "paymentId does not match the quote.", {
        payer,
      });
    }
    if (!sameRequirement(payload.accepted, challenge.requirement)) {
      throw new SpendControlError(
        "payment_proof_invalid",
        "accepted terms do not match the issued quote.",
        { payer },
      );
    }
    const resourceUrl = challenge.paymentRequired.resource.url;
    if (payload.resource.url !== resourceUrl) {
      throw new SpendControlError("payment_proof_invalid", "resource.url does not match the quote.", {
        payer,
      });
    }
    const intent = itemIntentFor(challenge.requirement, resourceUrl);
    if (!verifyItemIntent(payer, intent, payload.payload.signature)) {
      throw new SpendControlError("payment_proof_invalid", "Payment proof signature is invalid.", {
        payer,
      });
    }
    this.challenges.consume(nonce);
    const wallet = this.registry.require(payer);
    return this.deliver(item, wallet, challenge.requirement, nonce);
  }

  /** Trusted demo path. It uses the same wallet limits without an HTTP signature. */
  async buyDemo(itemId: string): Promise<PaywallPurchase | null> {
    const item = this.items.get(itemId);
    if (!item) return null;
    return this.deliver(item, this.wallet, this.requirementFor(item), randomUUID());
  }

  /** Runs the full 402 quote, demo-wallet proof, and signed retry flow in-process. */
  async buyWithDemoWallet(itemId: string): Promise<PaywallPurchase> {
    const required = this.challenge(itemId);
    const paymentId = required.accepts[0]?.extra.paymentId;
    if (typeof paymentId !== "string" || paymentId === "") {
      throw new SpendControlError("challenge_invalid", "Item quote has no paymentId.");
    }
    const header = this.signDemoItem(itemId, paymentId);
    return this.buy(itemId, header);
  }

  /** Signs one active item quote with the server-held demo wallet for the dashboard flow. */
  signDemoItem(itemId: string, paymentId: string): string {
    const challenge = this.challenges.get(paymentId);
    if (!challenge || challenge.scope.kind !== "item" || challenge.scope.itemId !== itemId) {
      throw new SpendControlError("challenge_invalid", "No open item quote matches that paymentId.", {
        payer: this.wallet.address,
      });
    }
    if (challenge.requirement.extra.paymentId !== paymentId) {
      throw new SpendControlError("challenge_invalid", "paymentId does not match the quote.", {
        payer: this.wallet.address,
      });
    }
    const resourceUrl = challenge.paymentRequired.resource.url;
    const intent = itemIntentFor(challenge.requirement, resourceUrl);
    const payload: PaymentPayload = {
      x402Version: X402_VERSION,
      resource: challenge.paymentRequired.resource,
      accepted: challenge.requirement,
      payload: {
        type: "stellar-channel-open",
        wallet: this.wallet.address,
        nonce: paymentId,
        signature: this.signItemIntent(intent),
      },
    };
    return encodeHeader(payload);
  }

  private async deliver(
    item: PaywallItem,
    wallet: AgentWallet,
    requirement: PaymentRequirement,
    paymentId: string,
  ): Promise<PaywallPurchase> {
    const priceUnits = BigInt(requirement.amount);
    let reservationId: string;
    try {
      reservationId = wallet.authorizeSession(requirement).reservationId;
    } catch (error) {
      throw this.withPayer(error, wallet.address);
    }
    try {
      const sale = await this.demo.settleItem({ paymentId, itemId: item.id, priceUnits });
      wallet.capture(reservationId, priceUnits);
      return this.purchaseFor(item, wallet, sale, paymentId);
    } catch (error) {
      wallet.release(reservationId);
      throw error instanceof SpendControlError ? this.withPayer(error, wallet.address) : error;
    }
  }

  private purchaseFor(
    item: PaywallItem,
    wallet: AgentWallet,
    sale: ItemSale,
    paymentId: string,
  ): PaywallPurchase {
    const info = this.itemInfo(item);
    const receipt: PaywallReceipt = {
      id: paymentId,
      itemId: item.id,
      itemLabel: item.label,
      mimeType: item.mimeType,
      priceUsdc: this.priceUsdc,
      channelAddress: this.demo.channelAddress,
      network: this.networkName,
      walletAddress: wallet.address,
      commitment: sale.commitment,
      settlement: sale.settlement,
      paidAt: new Date(this.now()).toISOString(),
    };
    return { item: info, receipt, content: item.content };
  }

  private itemInfo(item: PaywallItem): PaywallItemInfo {
    return {
      id: item.id,
      label: item.label,
      detail: item.detail,
      mimeType: item.mimeType,
      priceUsdc: this.priceUsdc,
    };
  }

  private resourceFor(item: PaywallItem): PaymentResource {
    return {
      url: `/api/x402/item?itemId=${encodeURIComponent(item.id)}`,
      description: `Fixed price item: ${item.label}`,
      mimeType: item.mimeType,
    };
  }

  private requirementFor(item: PaywallItem): PaymentRequirement {
    return {
      scheme: GLASSWING_SCHEME,
      network: this.network,
      amount: this.priceUnits.toString(),
      asset: this.asset,
      payTo: this.demo.merchantAddress,
      maxTimeoutSeconds: CHALLENGE_TIMEOUT_SECONDS,
      extra: {
        settlementModel: SETTLEMENT_MODEL,
        settlement: ITEM_SETTLEMENT,
        delivery: "single",
        itemId: item.id,
        itemLabel: item.label,
        priceUsdc: this.priceUsdc,
        priceUnits: this.priceUnits.toString(),
        tokenDecimals: this.decimals,
        channelAddress: this.demo.channelAddress,
        commitmentKey: this.demo.commitmentPublicKey,
      },
    };
  }

  private requireItem(itemId: string): PaywallItem {
    const item = this.items.get(itemId);
    if (!item) throw new Error(`Unknown item ${itemId}`);
    return item;
  }

  private withPayer(error: unknown, payer: string): unknown {
    if (error instanceof SpendControlError) {
      return new SpendControlError(error.code, error.message, { ...error.details, payer });
    }
    return error;
  }
}
