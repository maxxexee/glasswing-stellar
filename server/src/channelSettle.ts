/** On-chain settlement adapter: claims a signed cumulative commitment with the contract's `settle`. */

import {
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";

import type { Config } from "./config.js";

const BASE_FEE = "100000";
const TRANSACTION_TIMEOUT_SECONDS = 120;

export type ClaimInput = { channel: string; amount: bigint; signature: string };
export type ClaimResult = { txHash: string };

/** Reads and settles one channel contract. Amounts are channel-wide cumulative base units. */
export type ChannelSettler = {
  claim(input: ClaimInput): Promise<ClaimResult>;
  /** Total already withdrawn from the channel, in base units. */
  withdrawn(channel: string): Promise<bigint>;
};

export type ChannelSettlerOptions = {
  network: "testnet" | "mainnet";
  rpcUrl: string;
  /** Seed of the payee account. It authorizes `settle` and pays the network fee. */
  merchantSecret: string;
};

function networkPassphrase(network: ChannelSettlerOptions["network"]): string {
  return network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
}

/**
 * Builds the settler from gateway config. Returns null on local networks or when the
 * channel contract or merchant key is missing, so local dev keeps a simulated close.
 */
export function channelSettlerFromConfig(
  config: Pick<
    Config,
    "STELLAR_NETWORK" | "STELLAR_RPC_URL" | "CHANNEL_CONTRACT" | "MERCHANT_SECRET_KEY"
  >,
): ChannelSettler | null {
  const network = config.STELLAR_NETWORK;
  if (network === "local" || !config.CHANNEL_CONTRACT || !config.MERCHANT_SECRET_KEY) {
    return null;
  }
  return createChannelSettler({
    network,
    rpcUrl: config.STELLAR_RPC_URL,
    merchantSecret: config.MERCHANT_SECRET_KEY,
  });
}

/**
 * Creates a settler that calls `settle(amount, sig)` on the deployed channel.
 * `settle` pays the merchant the difference from what was already withdrawn and
 * leaves the channel open, so one channel can serve many sessions.
 */
export function createChannelSettler(options: ChannelSettlerOptions): ChannelSettler {
  const server = new rpc.Server(options.rpcUrl);
  const signer = Keypair.fromSecret(options.merchantSecret);
  const passphrase = networkPassphrase(options.network);

  return {
    async claim({ channel, amount, signature }: ClaimInput): Promise<ClaimResult> {
      const contract = new Contract(channel);
      const account = await server.getAccount(signer.publicKey());
      const operation = contract.call(
        "settle",
        nativeToScVal(amount, { type: "i128" }),
        nativeToScVal(Buffer.from(signature, "hex"), { type: "bytes" }),
      );
      const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
        .addOperation(operation)
        .setTimeout(TRANSACTION_TIMEOUT_SECONDS)
        .build();
      const prepared = await server.prepareTransaction(tx);
      prepared.sign(signer);
      const sent = await server.sendTransaction(prepared);
      if (sent.status !== "PENDING") {
        throw new Error(`Settlement broadcast failed with status ${sent.status}.`);
      }
      const result = await server.pollTransaction(sent.hash);
      if (result.status !== "SUCCESS") {
        throw new Error(`Settlement transaction ${sent.hash} ended with status ${result.status}.`);
      }
      return { txHash: sent.hash };
    },

    async withdrawn(channel: string): Promise<bigint> {
      const contract = new Contract(channel);
      const account = await server.getAccount(signer.publicKey());
      const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
        .addOperation(contract.call("withdrawn"))
        .setTimeout(TRANSACTION_TIMEOUT_SECONDS)
        .build();
      const simulation = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(simulation) || !simulation.result) {
        throw new Error(`Could not read channel state for ${channel}.`);
      }
      const value: unknown = scValToNative(simulation.result.retval);
      if (typeof value !== "bigint") {
        throw new Error("Channel withdrawn value is not an integer.");
      }
      return value;
    },
  };
}
