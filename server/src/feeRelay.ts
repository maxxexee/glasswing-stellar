/** Fee-bump relay: wraps one signed inner transaction in a sponsored Stellar fee bump. */

import {
  FeeBumpTransaction,
  Keypair,
  Networks,
  Transaction,
  TransactionBuilder,
  rpc,
} from "@stellar/stellar-sdk";

import type { Config } from "./config.js";

const FEE_BUMP_BASE_FEE_STROOPS = "200000";

export type FeeRelayResult = { hash: string; status: string };
export type FeeRelay = { relay(transactionXdr: string): Promise<FeeRelayResult> };

export type FeeRelayOptions = Pick<
  Config,
  "STELLAR_NETWORK" | "STELLAR_RPC_URL" | "FEE_BUMP_SECRET_KEY"
>;

function passphraseFor(network: FeeRelayOptions["STELLAR_NETWORK"]): string {
  return network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
}

/**
 * Builds and signs a fee-bump envelope around one signed inner transaction.
 * The sponsor pays the network fee; the inner transaction signatures stay intact.
 */
export function buildSponsoredFeeBump(
  transactionXdr: string,
  sponsorSecret: string,
  network: FeeRelayOptions["STELLAR_NETWORK"],
  baseFee = FEE_BUMP_BASE_FEE_STROOPS,
): string {
  const passphrase = passphraseFor(network);
  const inner = TransactionBuilder.fromXDR(transactionXdr, passphrase);
  if (!(inner instanceof Transaction)) {
    throw new Error("Fee relay expects a signed inner transaction, not a fee-bump envelope.");
  }
  if (inner.operations.length !== 1) {
    throw new Error("Fee relay accepts exactly one operation per transaction.");
  }
  if (inner.operations[0]?.type !== "invokeHostFunction") {
    throw new Error("Fee relay only sponsors Soroban contract calls.");
  }
  const sponsor = Keypair.fromSecret(sponsorSecret);
  const feeBump = TransactionBuilder.buildFeeBumpTransaction(
    sponsor,
    baseFee,
    inner,
    passphrase,
  );
  feeBump.sign(sponsor);
  return feeBump.toXDR();
}

/** Creates a relay bound to the configured sponsor account. Returns null when disabled or local. */
export function feeRelayFromConfig(config: FeeRelayOptions): FeeRelay | null {
  if (!config.FEE_BUMP_SECRET_KEY || config.STELLAR_NETWORK === "local") return null;
  const sponsorSecret = config.FEE_BUMP_SECRET_KEY;
  const passphrase = passphraseFor(config.STELLAR_NETWORK);
  const server = new rpc.Server(config.STELLAR_RPC_URL);

  return {
    async relay(transactionXdr: string): Promise<FeeRelayResult> {
      const xdr = buildSponsoredFeeBump(transactionXdr, sponsorSecret, config.STELLAR_NETWORK);
      const feeBump = TransactionBuilder.fromXDR(xdr, passphrase);
      if (!(feeBump instanceof FeeBumpTransaction)) {
        throw new Error("Fee relay produced an invalid fee-bump envelope.");
      }
      const sent = await server.sendTransaction(feeBump);
      if (sent.status !== "PENDING") {
        throw new Error(`Fee-bump broadcast failed with status ${sent.status}.`);
      }
      const result = await server.pollTransaction(sent.hash);
      return { hash: sent.hash, status: result.status };
    },
  };
}
