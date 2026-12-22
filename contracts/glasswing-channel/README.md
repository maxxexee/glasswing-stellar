# glasswing-channel

Soroban payment channel for Glasswing. Derived from
`stellar-experimental/one-way-channel` (Apache-2.0, unaudited) and kept compatible with the
`@stellar/mpp` channel mode.

## What this fork adds

- Session budget `max_amount`, fixed at open. `settle` and `close` reject any commitment above it with `Error::CommitmentExceedsBudget` (code 5). `Open` includes `max_amount`.
- Fixed spending policy `PolicyConfig` passed to the constructor:
  - `per_payment_cap`: maximum payout for one settlement delta.
  - `period_cap` and `period_duration_seconds`: cap per fixed time bucket, stored as `PeriodBucket` and `PeriodSpent`.
  - `merchant_cap`: maximum cumulative amount paid to the fixed recipient.
  - One-entry allowlist: the recipient `to` is fixed at open. `is_allowed_payee(address)` returns true only for that address.
  - `session_expires_at_ledger`: optional expiry ledger for the commitment signing key.
  - `recovery` and `recovery_delay_ledgers`: optional delayed owner handoff.
  - `fee_bps`, `fee_address`, `fee_sweep_min`: operator fee terms fixed at open.
- Session key controls:
  - `rotate_session_key(new_key, expires_at_ledger)` callable by the funder. Old key signatures stop working immediately.
  - `revoke_session_key()` callable by the funder. Settlements fail with `Error::SessionRevoked` until the key is rotated.
- Recovery controls:
  - `recovery_start()` callable by the recovery address. Starts the delay.
  - `recovery_claim()` callable after the delay. Makes the recovery address the new funder.
  - `recovery_cancel()` callable by the current funder.
- Fee accounting:
  - The fee is `payout * fee_bps / 10000`, rounded down, charged to the funder on top of the merchant payout and outside `max_amount`.
  - `AccruedFee` grows in contract storage. It sweeps to `fee_address` once it reaches `fee_sweep_min`.
  - On `close` or `refund`, an accrued fee below `fee_sweep_min` is waived.
  - `fee_bps` must be 0 or `fee_address` must be set, not the merchant, and not the channel contract.
- Getter functions: `policy`, `fee_bps`, `fee_address`, `fee_sweep_min`, `accrued_fee`, `per_payment_cap`, `period_cap`, `period_duration_seconds`, `period_bucket`, `period_spent`, `merchant_cap`, `merchant_paid`, `session_key`, `session_expires_at_ledger`, `session_revoked`, `recovery`, `recovery_effective_at_ledger`, `is_allowed_payee`.
- The rest of the upstream ABI and storage keys stay compatible for `token`, `from`, `to`, `refund_waiting_period`, `balance`, `deposited`, `withdrawn`, and `close`.

Constructor:

```
__constructor(token, from, commitment_key, to, amount, max_amount, refund_waiting_period, policy)
```

## Build and test

```sh
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Current result: 43 tests pass. The suite covers the upstream channel checks, exact budget,
over-budget rejection, per-payment cap, fixed period cap and bucket reset, merchant cap,
session key expiry, rotate and revoke, recovery delay and cancel, fee accrual, sweep, and
waiver on close or refund.

## Deployment

The live testnet channel is
`CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED`, with a 10 USDC deposit and a
1 USDC `max_amount` session budget. The deploy and constructor ran in one transaction at
ledger 6383364:
https://stellar.expert/explorer/testnet/tx/2fc6e4b8da70360554fb9bbd568449b288809fc0386e8b2e90b2a2be45f75da9

WASM upload transaction, ledger 6383318:
https://stellar.expert/explorer/testnet/tx/70a21c6a30497ab6c3447a34dac50fd3c115fcb76edaca3744ea159704443768

WASM hash: `54f78fc951564e6dc4257e7c9bf9193f8d5c0c0bf863fab4b4a71135c1c318aa`.

Live policy:
- Fee: 25 bps to `GA6Y7EUQJUL3DJOEZVFLRATAA5YHOT6Q7FWVHOOVEKY4ZZEP2VQHRQDE`, sweep at 1 USDC.
- Per-payment cap, period cap, and merchant cap: 1 USDC. Period is 86400 seconds.
- Session expiry: 0 (no expiry). The owner can rotate the key with an expiry.
- Recovery role: `GCDQVYOZHG3IB62RU544YKRE7T6MYND5H5MRDPNQYVJD2NN4IAM67HPY`, 1000 ledger delay.
- Refund waiting period: 17280 ledgers.

The earlier testnet channel
`CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT` was built before
`PolicyConfig` existed and is superseded by this deployment.

The gateway settles stream closes and item purchases through the contract when
`CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set. The owner keeps `close_start`,
`refund`, session key controls, and recovery; the payee keeps `settle` and `close`.

## Build command

```sh
stellar contract build --manifest-path contracts/glasswing-channel/Cargo.toml
```

## Attribution

See `NOTICE` for attribution and changes, and `LICENSE` for the Apache License 2.0 text.
Unaudited. Do not use with real funds.
