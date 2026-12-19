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

## Deploy sketch (next step)

```sh
stellar contract build --manifest-path contracts/glasswing-channel/Cargo.toml
stellar contract deploy \
  --wasm target/wasm32v1-none/release/glasswing_channel.wasm \
  --network testnet \
  --source <deployer-key> \
  -- \
  --token <USDC SAC> \
  --from <owner G...> \
  --commitment_key <32 byte hex key> \
  --to <payee G...> \
  --amount <deposit in base units> \
  --max_amount <session budget in base units> \
  --refund_waiting_period <ledgers>
```

The deploy is not done yet. The demo receipt marks its close as SIMULATED until this step is
run and wired into the gateway.

## Attribution

See `NOTICE`. Derived from `stellar-experimental/one-way-channel`, Apache License 2.0.
Unaudited. Do not use with real funds.
