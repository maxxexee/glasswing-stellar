/** Shapes returned by the Stellar gateway. No other source of truth. */

export type Network = "local" | "testnet" | "mainnet";

export type Health = {
  ok: boolean;
  network: Network;
  token: { code: string; contract: string | null; decimals: number };
  pricePerTokenUsdc: string;
  vaultCount: number;
  configured: { channel: boolean; mpp: boolean };
};

export type VaultSummary = {
  address: string;
  label: string;
  merchant: string;
  status: "open" | "closing" | "closed";
  createdAt: string;
};

export type VaultPolicy = {
  sessionBudgetUsdc: string;
  pricePerTokenUsdc: string;
  payee: string;
  refundWaitingLedgers: number;
};

export type StreamRow = {
  id: string;
  tokenIndex: number;
  tokens: number;
  cumulativeUsdc: string;
  signature: string;
  createdAt: string;
};

export type VaultView = {
  address: string;
  label: string;
  network: Network;
  status: "open" | "closing" | "closed";
  explorerUrl: string | null;
  owner: string;
  merchant: string;
  budgetUsdc: string;
  committedUsdc: string;
  withdrawnUsdc: string;
  leftUsdc: string;
  tokens: number;
  policy: VaultPolicy | null;
};
