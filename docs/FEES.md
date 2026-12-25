# Fee model

Glasswing uses a hosted subscription plus a small on-chain settlement fee. There is no token.

## On-chain fee terms

The channel constructor fixes the fee terms in `PolicyConfig`:

- `fee_bps`: rate in basis points. Hosted default is 25 bps (0.25%). Self-hosted is 0 bps.
- `fee_address`: the operator wallet that receives swept fees. It must not be the merchant or the channel contract.
- `fee_sweep_min`: minimum accrued fee before a sweep, in token base units. Hosted default is 1 USDC (`10000000` at 7 decimals).

The fee is charged to the funder on top of the merchant payout. It does not reduce the
merchant payout, and it does not count against the session `max_amount` or the spending
caps. The funder should keep a small fee buffer in the channel deposit.

On each `settle` or `close` with a payout:

1. The fee is `payout * fee_bps / 10000`, rounded down to the token base unit.
2. The fee is added to `AccruedFee` in contract storage.
3. If `AccruedFee >= fee_sweep_min`, the whole accrued amount moves to `fee_address` in one transfer and `AccruedFee` resets to zero.
4. On `close` or `refund`, accrued fees below `fee_sweep_min` are waived and stay with the funder.

This avoids a token transfer for every micro-payment. It also avoids a minimum charge that
would eat tiny x402 items and streaming sessions.

## Why this model fits Stellar

- Stellar network fees are paid in XLM by the merchant settlement account, not in USDC. The
  operator fee is the USDC revenue line.
- Stellar token transfers can carry tiny amounts. A 25 bps fee on a 0.002 USDC demo item is
  0.000005 USDC. Per-payment sweeps would create dust transfers, so fees accrue in contract
  storage and sweep only at the threshold.
- Streaming sessions and fixed price items settle in batches. The fee is charged once per
  settlement payout, so batching amortizes the XLM transaction cost.
- The hosted subscription pays for fixed costs: hosting, monitoring, history, alerts, and
  support. The basis-point fee pays for protocol work. Self-hosted operators set 0 bps and
  keep all payment volume.
- Integer rounding can make the fee zero on very small payouts. That is intentional for
  micro-payments below one base unit of fee.

## Unit economics

The fee is not a claim that tiny demo volume pays for infrastructure. Examples at 25 bps:

| Monthly settled volume | Operator fee | Use |
| --- | --- | --- |
| 1,000 USDC | 2.50 USDC | Small sandbox or pilot |
| 10,000 USDC | 25 USDC | Hosted starter plan range |
| 100,000 USDC | 250 USDC | Team plan range |
| 1,000,000 USDC | 2,500 USDC | Larger deployment |

The hosted plan prices and the split between subscription and fee are a starting position,
not validated pricing. No customer has paid yet.

## Fee relay

`POST /api/relay/fee-bump` accepts one signed Stellar Soroban contract-call transaction as
base64 XDR. The gateway wraps it in a Stellar fee-bump transaction signed by
`FEE_BUMP_SECRET_KEY` and submits it. This lets an owner or agent sign a transaction without
holding XLM for the network fee. The relay is disabled when `FEE_BUMP_SECRET_KEY` is unset or
on the `local` network. It accepts one `invokeHostFunction` operation and pays only the
network fee. It has no authentication or rate limit in this build; use a small sponsor
balance and add rate limits before production.

## Deployment status

The fee fields, session key expiry, recovery role, period cap, per-payment cap, merchant
cap, and allowlist check are in `contracts/glasswing-channel/src/` (fees, policy, recovery,
session, and settle modules) and covered by `cargo test` (43 tests). `recovery_claim` clears
the recovery role. The live testnet channel below was deployed before that clear change;
redeploy to pick it up. The live testnet channel is
`CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED`. It charges 25 bps to the owner address
`GA6Y7EUQJUL3DJOEZVFLRATAA5YHOT6Q7FWVHOOVEKY4ZZEP2VQHRQDE`, accrues fees in contract storage,
and sweeps at 1 USDC. The per-payment, period, and merchant caps are 1 USDC. See the
deployment section in `contracts/glasswing-channel/README.md`.
