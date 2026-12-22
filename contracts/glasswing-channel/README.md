# glasswing-channel

Soroban payment channel for Glasswing. Derived from
`stellar-experimental/one-way-channel` (Apache-2.0, unaudited) and kept compatible with the
`@stellar/mpp` channel mode.

## What this fork adds

A session budget, `max_amount`, fixed when the channel opens.

- `__constructor(token, from, commitment_key, to, amount, max_amount, refund_waiting_period)`
  adds `max_amount` after `amount`.
- `max_amount()` returns the budget.
- `settle(amount, sig)` and `close(amount, sig)` reject any commitment above `max_amount` with
  `Error::CommitmentExceedsBudget` (code 5). One base unit above the cap fails, even with a
  valid signature.
- The `Open` event includes `max_amount`.
- The budget is independent from the deposit. A funder can `top_up` without raising the
  agent's limit. The token balance still caps what can be paid out.

Everything else keeps the upstream ABI and storage keys, so the MPP SDK can read
`token`, `from`, `to`, `refund_waiting_period`, `balance`, `deposited`, `withdrawn`, and
`CloseEffectiveAtLedger`, and can call `close`.

## Build and test

```sh
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Current result: 31 tests pass, including the upstream suite plus exact-cap, over-cap,
close-over-cap, and cross-channel replay tests.

## Deployment

The contract is deployed on Stellar testnet at
`CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT`, with a 10 USDC deposit and a
1 USDC `max_amount` session budget. The contract deploy and constructor ran in one
transaction at ledger 6362656:
https://stellar.expert/explorer/testnet/tx/9fe797c749b5efdbbc9a7f24344e9deac11a019aa0c8124e0e617861cce4914d

The gateway settles stream closes and item purchases through the contract when
`CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set. The owner keeps `close_start` and
`refund`; the payee keeps `settle` and `close`.

## Build command

```sh
stellar contract build --manifest-path contracts/glasswing-channel/Cargo.toml
```

## Attribution

See `NOTICE` for attribution and changes, and `LICENSE` for the Apache License 2.0 text.
Unaudited. Do not use with real funds.
