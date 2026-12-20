import type { WalletLimits } from "../api/types.js";
import { formatUnits } from "./units.js";

const TESTNET_USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const SAVED_LIMIT_UNITS = 10_000_000n;
const WINDOW_MS = 24 * 60 * 60 * 1_000;

type WalletState = {
  budgetUnits: bigint;
  provider: string;
  commitmentKey: string;
  spent: bigint;
  pending: bigint;
  ledger: Array<{ amountUnits: bigint; at: string }>;
};

export type PreviewWallet = {
  canOpen(): boolean;
  beginSession(): void;
  settle(committed: bigint, at: string): void;
  seed(committed: bigint, at: string): void;
  view(): WalletLimits;
};

function walletView(state: WalletState): WalletLimits {
  const used = state.spent + state.pending;
  const remaining = used >= SAVED_LIMIT_UNITS ? 0n : SAVED_LIMIT_UNITS - used;
  return {
    wallet: {
      id: `wallet_${state.commitmentKey.slice(0, 12)}`,
      name: "preview-agent-wallet",
      address: state.commitmentKey,
    },
    policy: {
      savedLimitUsdc: formatUnits(SAVED_LIMIT_UNITS),
      windowMs: WINDOW_MS,
      maxAmountPerPaymentUsdc: formatUnits(state.budgetUnits),
      allowedNetworks: ["stellar:testnet"],
      allowedAssets: [TESTNET_USDC],
      allowedPayees: [state.provider],
      approachingLimitThresholds: [0.8, 0.95],
    },
    spend: {
      spentInWindowUsdc: formatUnits(state.spent),
      pendingUsdc: formatUnits(state.pending),
      remainingUsdc: formatUnits(remaining),
    },
    ledger: state.ledger.slice(-50).map((row) => ({
      amountUsdc: formatUnits(row.amountUnits),
      asset: TESTNET_USDC,
      network: "stellar:testnet",
      payTo: state.provider,
      at: row.at,
    })),
  };
}

export function createPreviewWallet(
  budgetUnits: bigint,
  provider: string,
  commitmentKey: string,
): PreviewWallet {
  const state: WalletState = { budgetUnits, provider, commitmentKey, spent: 0n, pending: 0n, ledger: [] };
  const settle = (committed: bigint, at: string): void => {
    state.pending = state.pending >= budgetUnits ? state.pending - budgetUnits : 0n;
    if (committed > 0n) {
      state.spent += committed;
      state.ledger.push({ amountUnits: committed, at });
    }
  };
  return {
    canOpen: () => state.spent + state.pending + budgetUnits <= SAVED_LIMIT_UNITS,
    beginSession: () => {
      state.pending += budgetUnits;
    },
    settle,
    seed: (committed, at) => {
      state.spent += committed;
      state.ledger.push({ amountUnits: committed, at });
    },
    view: () => walletView(state),
  };
}
