import type { Health, VaultSummary, VaultView, StreamRow } from "./types.js";

/** Storage boundary. The gateway reads vaults through this seam, so the backend can change. */
export type VaultQuery = {
  list(): Promise<VaultSummary[]>;
  get(address: string): Promise<VaultView | null>;
  streams(address: string, limit: number): Promise<StreamRow[]>;
};

export const emptyVaultQuery: VaultQuery = {
  list: async () => [],
  get: async () => null,
  streams: async () => [],
};

export type HealthInput = {
  network: Health["network"];
  token: Health["token"];
  pricePerTokenUsdc: string;
  vaultCount: number;
  configured: Health["configured"];
};
