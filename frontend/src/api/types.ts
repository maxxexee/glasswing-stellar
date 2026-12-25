/** Shapes returned by the Glasswing gateway. */

export type Network = "local" | "testnet" | "mainnet";

/** A session meters either output tokens or elapsed seconds. */
export type BillingMode = "token" | "second";

export type FeeModelInfo = {
  bps: number;
  sweepMinUsdc: string;
  recipientConfigured: boolean;
  hosted: boolean;
  note: string;
};

export type Health = {
  ok: boolean;
  network: Network;
  token: { code: string; contract: string | null; decimals: number };
  pricePerTokenUsdc: string;
  channelCount: number;
  configured: { channel: boolean; mpp: boolean; feeRelay: boolean };
  fee: FeeModelInfo;
};

export type MerchantRecord = {
  id: string;
  name: string;
  url: string;
  payTo: string;
  asset: string;
  priceUsdc: string;
  itemId: string | null;
  description: string;
  proof: string;
  verified: true;
};

export type ChatResponse = {
  reply: string;
  merchant: MerchantRecord | null;
  purchase: PaywallPurchase | null;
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
  pricePerSecondUsdc: string;
  pricePerItemUsdc: string;
  payee: string;
  refundWaitingLedgers: number;
  commitmentKey: string;
};

/** Payment activity is one streamed unit or one fixed price item. */
export type ActivityMode = BillingMode | "item";

export type StreamRow = {
  id: string;
  sessionId: string;
  billingMode: ActivityMode;
  unitIndex: number;
  units: number;
  itemId?: string;
  cumulativeUsdc: string;
  signature: string;
  createdAt: string;
};

export type PaywallItemInfo = {
  id: string;
  label: string;
  detail: string;
  mimeType: string;
  priceUsdc: string;
};

export type PaywallInfo = {
  items: PaywallItemInfo[];
  mode: { content: "pre-made"; settlement: "simulated" | "onchain"; note: string };
};

export type PaywallReceipt = {
  id: string;
  itemId: string;
  itemLabel: string;
  mimeType: string;
  priceUsdc: string;
  channelAddress: string;
  network: Network;
  walletAddress: string;
  commitment: CommitmentView;
  settlement: SettlementView;
  paidAt: string;
};

export type PaywallPurchase = {
  item: PaywallItemInfo;
  receipt: PaywallReceipt;
  content: string;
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
  billingMode: BillingMode;
  units: number;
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

type SessionBase = {
  id: string;
  channelAddress: string;
  network: Network;
  presetId: string;
  phase: SessionPhase;
  committedUsdc: string;
  budgetUsdc: string;
  leftUsdc: string;
  latestCommitment: CommitmentView;
  startedAt: string;
};

export type TokenMeter = {
  billingMode: "token";
  tokensDelivered: number;
  totalTokens: number | null;
  pricePerTokenUsdc: string;
};

export type SecondMeter = {
  billingMode: "second";
  secondsDelivered: number;
  totalSeconds: number | null;
  pricePerSecondUsdc: string;
};

export type SessionMeter = TokenMeter | SecondMeter;

export type SessionReceipt = SessionBase &
  SessionMeter & {
    outcome: SessionOutcome;
    settlement: SettlementView;
    endedAt: string;
  };

export type SessionView = SessionBase &
  SessionMeter & {
    outcome: SessionOutcome | null;
    settlement: SettlementView | null;
    endedAt: string | null;
  };

export type DemoPreset = {
  id: string;
  label: string;
  detail: string;
  hint: string;
  tokens: number;
  seconds: number;
};

export type DemoPromptInfo = {
  enabled: boolean;
  maxChars: number;
};

export type ProofSettlement = {
  kind: "stream" | "item";
  txHash: string;
  explorerUrl: string | null;
  amountUsdc: string;
  units: number;
  billingMode: BillingMode | "item";
  settledAt: string;
};

export type DemoProofInfo = {
  channelExplorerUrl: string | null;
  latestSettlement: ProofSettlement | null;
};

export type DemoInfo = {
  channelAddress: string;
  pricePerTokenUsdc: string;
  pricePerSecondUsdc: string;
  budgetUsdc: string;
  tokenIntervalMs: number;
  secondIntervalMs: number;
  tokensPerSecond: number;
  presets: DemoPreset[];
  prompt: DemoPromptInfo;
  proof: DemoProofInfo;
  mode: { tokens: "scripted" | "model"; settlement: "simulated" | "onchain"; note: string };
};

type ChallengeBase = {
  type: "challenge";
  sessionId: string;
  channelAddress: string;
  network: Network;
  protocol: "mpp";
  scheme: "channel";
  asset: string;
  budgetUsdc: string;
  budgetUnits: string;
  commitmentKey: string;
  initialCommitment: CommitmentView;
};

export type TokenChallengeEvent = ChallengeBase & {
  billingMode: "token";
  pricePerTokenUsdc: string;
  pricePerTokenUnits: string;
  maxTokens: number;
  totalTokens: number | null;
};

export type SecondChallengeEvent = ChallengeBase & {
  billingMode: "second";
  pricePerSecondUsdc: string;
  pricePerSecondUnits: string;
  maxSeconds: number;
  totalSeconds: number | null;
  tokensPerSecond: number;
};

export type ChallengeEvent = TokenChallengeEvent | SecondChallengeEvent;

export type TokenEvent = {
  type: "token";
  billingMode: "token";
  sessionId: string;
  index: number;
  text: string;
  totalTokens: number | null;
  tokensDelivered: number;
  commitment: CommitmentView;
  committedUsdc: string;
  leftUsdc: string;
  budgetUsdc: string;
};

export type SecondTickEvent = {
  type: "tick";
  billingMode: "second";
  sessionId: string;
  index: number;
  text: string;
  totalSeconds: number | null;
  secondsDelivered: number;
  commitment: CommitmentView;
  committedUsdc: string;
  leftUsdc: string;
  budgetUsdc: string;
};

export type MeteredChunkEvent = TokenEvent | SecondTickEvent;

export type ReceiptEvent = { type: "receipt"; receipt: SessionReceipt };
export type StreamErrorEvent = { type: "error"; code: string; message: string };
export type StreamEvent = ChallengeEvent | MeteredChunkEvent | ReceiptEvent | StreamErrorEvent;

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
    owner?: string;
  };
  identity?: { address: string; walletName: string | null; expiresAt: string };
  spend: { spentInWindowUsdc: string; pendingUsdc: string; remainingUsdc: string };
  ledger: Array<{
    amountUsdc: string;
    asset: string;
    network: string;
    payTo: string;
    at: string;
  }>;
};
