import type { ChannelSummary, ChannelView, StreamRow } from "./types.js";

/** Storage boundary. Routes read channels through this seam, so the backend can change. */
export type ChannelQuery = {
  list(): Promise<ChannelSummary[]>;
  get(address: string): Promise<ChannelView | null>;
  streams(address: string, limit: number): Promise<StreamRow[]>;
};
