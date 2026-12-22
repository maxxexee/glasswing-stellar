import { Account, FeeBumpTransaction, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { buildSponsoredFeeBump } from "./feeRelay.js";

const CONTRACT_ID = "CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT";

function signedContractCall() {
  const innerKey = Keypair.random();
  const sponsorKey = Keypair.random();
  const tx = new TransactionBuilder(new Account(innerKey.publicKey(), "0"), {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: CONTRACT_ID,
        function: "withdrawn",
        args: [],
      }),
    )
    .setTimeout(60)
    .build();
  tx.sign(innerKey);
  return { tx, sponsorKey };
}

describe("fee relay", () => {
  it("wraps a signed contract call and preserves the inner signature", () => {
    const { tx, sponsorKey } = signedContractCall();
    const xdr = buildSponsoredFeeBump(tx.toXDR(), sponsorKey.secret(), "testnet");
    const feeBump = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    expect(feeBump).toBeInstanceOf(FeeBumpTransaction);
    if (!(feeBump instanceof FeeBumpTransaction)) return;
    expect(feeBump.feeSource).toBe(sponsorKey.publicKey());
    expect(feeBump.innerTransaction.toXDR()).toBe(tx.toXDR());
    expect(feeBump.signatures.length).toBe(1);
  });

  it("rejects a transaction with more than one operation", () => {
    const innerKey = Keypair.random();
    const sponsorKey = Keypair.random();
    const tx = new TransactionBuilder(new Account(innerKey.publicKey(), "0"), {
      fee: "100000",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
      .addOperation(Operation.bumpSequence({ bumpTo: "3" }))
      .setTimeout(60)
      .build();
    tx.sign(innerKey);
    expect(() => buildSponsoredFeeBump(tx.toXDR(), sponsorKey.secret(), "testnet")).toThrow(
      "exactly one operation",
    );
  });

  it("rejects a non-contract operation", () => {
    const innerKey = Keypair.random();
    const sponsorKey = Keypair.random();
    const tx = new TransactionBuilder(new Account(innerKey.publicKey(), "0"), {
      fee: "100000",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.bumpSequence({ bumpTo: "2" }))
      .setTimeout(60)
      .build();
    tx.sign(innerKey);
    expect(() => buildSponsoredFeeBump(tx.toXDR(), sponsorKey.secret(), "testnet")).toThrow(
      "only sponsors Soroban contract calls",
    );
  });
});
