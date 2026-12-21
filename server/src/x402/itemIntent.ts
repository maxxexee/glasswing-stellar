/** Signed open intent for one fixed price x402 item purchase. */

import { Keypair } from "@stellar/stellar-sdk";

import { extraNumber, extraString } from "./protocol.js";
import type { PaymentRequirement } from "./types.js";

const SIGNATURE_PATTERN = /^[0-9a-f]{128}$/i;

export type ItemIntent = {
  network: string;
  asset: string;
  payTo: string;
  amount: string;
  channelAddress: string;
  commitmentKey: string;
  itemId: string;
  tokenDecimals: number;
  nonce: string;
  expiresAt: string;
  resourceUrl: string;
};

/** Extracts canonical item purchase fields from a server-issued requirement. */
export function itemIntentFor(requirement: PaymentRequirement, resourceUrl: string): ItemIntent {
  return {
    network: requirement.network,
    asset: requirement.asset,
    payTo: requirement.payTo,
    amount: requirement.amount,
    channelAddress: extraString(requirement, "channelAddress"),
    commitmentKey: extraString(requirement, "commitmentKey"),
    itemId: extraString(requirement, "itemId"),
    tokenDecimals: extraNumber(requirement, "tokenDecimals"),
    nonce: extraString(requirement, "paymentId"),
    expiresAt: extraString(requirement, "expiresAt"),
    resourceUrl,
  };
}

/** Canonical bytes an agent wallet signs to buy one fixed price item. */
export function buildItemIntentMessage(intent: ItemIntent): Buffer {
  const lines = [
    "glasswing.x402.item.open.v1",
    `network=${intent.network}`,
    `asset=${intent.asset}`,
    `payTo=${intent.payTo}`,
    `amount=${intent.amount}`,
    `channelAddress=${intent.channelAddress}`,
    `commitmentKey=${intent.commitmentKey}`,
    `itemId=${intent.itemId}`,
    `tokenDecimals=${intent.tokenDecimals}`,
    `nonce=${intent.nonce}`,
    `expiresAt=${intent.expiresAt}`,
    `resourceUrl=${intent.resourceUrl}`,
  ];
  return Buffer.from(lines.join("\n"), "utf8");
}

export function signItemIntent(secretSeed: string, intent: ItemIntent): string {
  return Keypair.fromSecret(secretSeed).sign(buildItemIntentMessage(intent)).toString("hex");
}

export function verifyItemIntent(
  walletAddress: string,
  intent: ItemIntent,
  signatureHex: string,
): boolean {
  if (!SIGNATURE_PATTERN.test(signatureHex)) return false;
  try {
    return Keypair.fromPublicKey(walletAddress).verify(
      buildItemIntentMessage(intent),
      Buffer.from(signatureHex, "hex"),
    );
  } catch {
    return false;
  }
}
