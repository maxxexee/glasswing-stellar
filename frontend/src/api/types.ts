/** Shapes returned by the Glasswing gateway. */

export type Network = "local" | "testnet" | "mainnet";

export type Health = {
  ok: boolean;
  network: Network;
  token: { code: string; contract: string | null; decimals: number };
  pricePerTokenUsdc: string;
  channelCount: number;
  configured: { channel: boolean; mpp: boolean };
};

export type ChannelStatus = "open" | "closing" | "closed";

export type ChannelSummary = {
  address: string;
  label: string;
  merchant: string;
  status: ChannelStatus;
  createdAt: string;
};

export type ChannelPolicy = {
  sessionBudgetUsdc: string;
  pricePerTokenUsdc: string;
  payee: string;
  refundWaitingLedgers: number;
  commitmentKey: string;
};

export type StreamRow = {
  id: string;
  sessionId: string;
  tokenIndex: number;
  tokens: number;
  cumulativeUsdc: string;
  signature: string;
  createdAt: string;
};

export type ChannelView = {
  address: string;
  label: string;
  network: Network;
  status: ChannelStatus;
  explorerUrl: string | null;
  owner: string;
  merchant: string;
  budgetUsdc: string;
  committedUsdc: string;
  withdrawnUsdc: string;
  leftUsdc: string;
  tokens: number;
  policy: ChannelPolicy;
};

export type SessionOutcome = "completed" | "walked_away" | "budget_exhausted";
export type SessionPhase = "streaming" | "walked_away" | "budget_exhausted" | "ended" | "settled";

export type CommitmentView = { amountUnits: string; signature: string };

export type SettlementView = {
  mode: "simulated" | "onchain";
  txHash: string | null;
  ledger: number | null;
  closeEffectiveAtLedger: number | null;
  note: string;
};

export type SessionReceipt = {
  id: string;
  channelAddress: string;
  network: Network;
  presetId: string;
  phase: SessionPhase;
  outcome: SessionOutcome;
  tokensDelivered: number;
  totalTokens: number;
  committedUsdc: string;
  budgetUsdc: string;
  leftUsdc: string;
  pricePerTokenUsdc: string;
  latestCommitment: CommitmentView;
  settlement: SettlementView;
  startedAt: string;
  endedAt: string;
};

export type DemoPreset = { id: string; label: string; detail: string; tokens: number };

export type DemoInfo = {
  channelAddress: string;
  pricePerTokenUsdc: string;
  budgetUsdc: string;
  tokenIntervalMs: number;
  presets: DemoPreset[];
  mode: { tokens: "scripted"; settlement: "simulated"; note: string };
};

export type ChallengeEvent = {
  type: "challenge";
  sessionId: string;
  channelAddress: string;
  network: Network;
  protocol: "mpp";
  scheme: "channel";
  asset: string;
  pricePerTokenUsdc: string;
  pricePerTokenUnits: string;
  budgetUsdc: string;
  budgetUnits: string;
  maxTokens: number;
  totalTokens: number;
  commitmentKey: string;
  initialCommitment: CommitmentView;
};

export type TokenEvent = {
  type: "token";
  sessionId: string;
  index: number;
  text: string;
  totalTokens: number;
  tokensDelivered: number;
  commitment: CommitmentView;
  committedUsdc: string;
  leftUsdc: string;
  budgetUsdc: string;
};

export type ReceiptEvent = { type: "receipt"; receipt: SessionReceipt };
export type StreamEvent = ChallengeEvent | TokenEvent | ReceiptEvent;

export type WalletLimits = {
  wallet: { id: string; name: string; address: string };
  policy: {
    savedLimitUsdc: string;
    windowMs: number;
    maxAmountPerPaymentUsdc: string | null;
    allowedNetworks: string[];
    allowedAssets: string[];
    allowedPayees: string[];
    approachingLimitThresholds: number[];
  };
  spend: { spentInWindowUsdc: string; pendingUsdc: string; remainingUsdc: string };
  ledger: Array<{
    amountUsdc: string;
    asset: string;
    network: string;
    payTo: string;
    at: string;
  }>;
};
