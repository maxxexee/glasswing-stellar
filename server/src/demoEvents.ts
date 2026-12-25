/** Session event and view builders for the demo gateway. Pure functions over session state. */

import type { SessionEntry } from "./demoSupport.js";
import type { MeteredSession, SessionSnapshot, UnitGrant } from "./meteredSession.js";
import { formatUnits } from "./metering.js";
import type {
  ChallengeEvent,
  CommitmentView,
  Network,
  SecondTickEvent,
  SessionReceipt,
  SessionView,
  TokenEvent,
} from "./types.js";

export type DemoEventContext = {
  network: Network;
  channelAddress: string;
  commitmentPublicKey: string;
  tokenCode: string;
  budgetUsdc: string;
  decimals: number;
  priceUsdc: string;
  priceSecondUsdc: string;
  priceUnitsValue: bigint;
  priceSecondUnitsValue: bigint;
  budgetUnitsValue: bigint;
  tokensPerSecond: number;
};

export function commitmentView(snapshot: SessionSnapshot): CommitmentView {
  return {
    amountUnits: snapshot.latestCommitment.amountUnits.toString(),
    signature: snapshot.latestCommitment.signature,
  };
}

export function challengeEvent(context: DemoEventContext, engine: MeteredSession): ChallengeEvent {
  const snapshot = engine.snapshot();
  const base = {
    type: "challenge" as const,
    sessionId: snapshot.id,
    channelAddress: snapshot.channelAddress,
    network: snapshot.network,
    protocol: "mpp" as const,
    scheme: "channel" as const,
    asset: context.tokenCode,
    budgetUsdc: context.budgetUsdc,
    budgetUnits: context.budgetUnitsValue.toString(),
    commitmentKey: context.commitmentPublicKey,
    initialCommitment: commitmentView(snapshot),
  };
  if (snapshot.billingMode === "second") {
    return {
      ...base,
      billingMode: "second",
      pricePerSecondUsdc: context.priceSecondUsdc,
      pricePerSecondUnits: context.priceSecondUnitsValue.toString(),
      maxSeconds: engine.maxUnits,
      totalSeconds: snapshot.totalUnits,
      tokensPerSecond: context.tokensPerSecond,
    };
  }
  return {
    ...base,
    billingMode: "token",
    pricePerTokenUsdc: context.priceUsdc,
    pricePerTokenUnits: context.priceUnitsValue.toString(),
    maxTokens: engine.maxUnits,
    totalTokens: snapshot.totalUnits,
  };
}

export function tokenEvent(
  context: DemoEventContext,
  entry: SessionEntry,
  grant: UnitGrant,
): TokenEvent {
  const snapshot = entry.engine.snapshot();
  return {
    type: "token",
    billingMode: "token",
    sessionId: snapshot.id,
    index: grant.index,
    text: grant.text,
    totalTokens: grant.totalUnits,
    tokensDelivered: snapshot.unitsDelivered,
    commitment: {
      amountUnits: grant.commitment.amountUnits.toString(),
      signature: grant.commitment.signature,
    },
    committedUsdc: formatUnits(grant.committedUnits, context.decimals),
    leftUsdc: formatUnits(grant.leftUnits, context.decimals),
    budgetUsdc: context.budgetUsdc,
  };
}

export function secondTickEvent(
  context: DemoEventContext,
  entry: SessionEntry,
  grant: UnitGrant,
): SecondTickEvent {
  const snapshot = entry.engine.snapshot();
  return {
    type: "tick",
    billingMode: "second",
    sessionId: snapshot.id,
    index: grant.index,
    text: grant.text,
    totalSeconds: grant.totalUnits,
    secondsDelivered: snapshot.unitsDelivered,
    commitment: {
      amountUnits: grant.commitment.amountUnits.toString(),
      signature: grant.commitment.signature,
    },
    committedUsdc: formatUnits(grant.committedUnits, context.decimals),
    leftUsdc: formatUnits(grant.leftUnits, context.decimals),
    budgetUsdc: context.budgetUsdc,
  };
}

export function toReceipt(
  context: DemoEventContext,
  entry: SessionEntry,
  snapshot: SessionSnapshot,
): SessionReceipt {
  const view = toView(context, entry, snapshot);
  if (view.outcome === null || view.settlement === null || view.endedAt === null) {
    throw new Error("settled session is missing outcome, settlement, or end time");
  }
  const { outcome, settlement, endedAt, ...rest } = view;
  return { ...rest, outcome, settlement, endedAt };
}

export function toView(
  context: DemoEventContext,
  entry: SessionEntry,
  snapshot: SessionSnapshot,
): SessionView {
  const base = {
    id: snapshot.id,
    channelAddress: snapshot.channelAddress,
    network: snapshot.network,
    presetId: entry.presetId,
    phase: snapshot.phase,
    outcome: snapshot.outcome,
    committedUsdc: formatUnits(snapshot.committedUnits, context.decimals),
    budgetUsdc: context.budgetUsdc,
    leftUsdc: formatUnits(snapshot.budgetUnits - snapshot.committedUnits, context.decimals),
    latestCommitment: commitmentView(snapshot),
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
      pricePerSecondUsdc: context.priceSecondUsdc,
    };
  }
  return {
    ...base,
    billingMode: "token",
    tokensDelivered: snapshot.unitsDelivered,
    totalTokens: snapshot.totalUnits,
    pricePerTokenUsdc: context.priceUsdc,
  };
}
