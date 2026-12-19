# Full Orbit plan

## Event

Stellar Hacks: Full Orbit, by the Stellar Development Foundation.

- Submissions: December 14 to 29, 2026.
- Prize pool: 10,000 USD in XLM, top 10 projects.
- Judging: working product 30, innovation 25, market fit 25, code quality 20.
- Only work done during the hackathon is scored.
- Required: open-source repo, something that runs on Stellar with contract IDs or transaction
  hashes, and a clear "How to run" section.
- A demo video is optional.

## The idea

From the Full Orbit Ideas tab, Wild level:

> Pay per token. Streaming micropayments for AI inference over MPP payment channels, metered by
> the second or by the token.

This also covers the Medium idea "Agent wallet with real limits": a smart account that lets an
agent pay over x402 or MPP, inside a budget and only to approved merchants.

The field is crowded with x402 paywalls, agent registries, and proof-of-reserves demos. Full
Orbit lists those under "Already built (a lot)". Streaming per-token inference over an MPP
session channel, with an on-chain budget, is the less crowded part of the board.

## What Glasswing is

One sentence: a vault where an agent streams USDC per token to one inference provider, inside a
budget enforced by a Soroban contract.

- Owner opens a channel with a session budget in USDC, one payee (the inference provider) and a
  refund delay. The owner key can close and reclaim the unspent balance.
- Agent holds a commitment key. It signs cumulative vouchers off chain for each token it receives.
- Gateway asks for a 402 per token batch, verifies the voucher against the on-chain commitment
  key, and releases the next tokens.
- When the stream ends, the provider settles or closes on chain with the highest voucher. The
  contract transfers the committed amount in USDC, capped at the session budget, and returns the
  rest to the owner.

## Architecture

```
site/                 landing and sign-in pages
frontend/             React dashboard: vault list, stream view, policy, proof
server/               Express gateway
  config.ts           validated env, optional values until deploy
  metering.ts         USDC fixed point and per-token math (tested)
  routes.ts           health, vaults, streams
  store.ts            storage seam (file or sqlite comes next)
  mpp/                MPP session server (next)
  stellar/            RPC reads, close and settle (next)
contracts/
  glasswing-channel/  Soroban channel with a session budget (next)
```

### Contract

Fork of `stellar-experimental/one-way-channel` (Apache-2.0, unaudited), kept compatible with
`@stellar/mpp` channel mode:

- Same commitment format: XDR map with domain `chancmmt`, network id, channel address, amount.
- Same getters the SDK reads: `balance`, `deposited`, `withdrawn`, `token`, `from`, `to`,
  `refund_waiting_period`.
- Same instance key `CloseEffectiveAtLedger` for close status.
- Same `settle(amount, sig)` and `close(amount, sig)` entry points.
- Added policy: `max_amount` set at construction. `settle` and `close` reject any commitment
  above it. The payee is fixed as `to`. The owner can `close_start` and `refund` after the delay.

Why a fork instead of the upstream contract alone: the upstream deposit is the only cap. The fork
adds a named session budget and rejects any settlement that passes it, even if a compromised
agent key signs a larger voucher.

### Gateway

- `@stellar/mpp/channel/server` creates the 402 challenge and verifies each commitment.
- Price per token is fixed by config (`PRICE_PER_TOKEN_USDC`, default 0.0001 USDC).
- Each token request moves the cumulative commitment by one token price.
- The gateway stores accepted commitments and stream rows, and can call
  `closeWithLatestCommitment` when the stream ends.
- The dashboard reads vault state from chain and stream rows from the gateway.

### Demo path

1. Open the demo vault. It shows the session budget, the payee, and the stream.
2. Press Run stream. The agent asks the gateway for the next tokens.
3. The page shows tokens arriving, the cumulative commitment rising, and the remaining budget.
4. Press Settle. The close transaction lands on testnet. The page shows the hash and the
   explorer link.
5. A negative case: a voucher above the budget is rejected, and the page shows why.

## Rubric map

| Criterion | Points | What proves it |
| --- | --- | --- |
| Working product | 30 | Deployed contract ID, live gateway, real testnet close hash, judge path that runs with no wallet |
| Innovation | 25 | Streaming per-token inference over MPP session commitments with an on-chain session budget. Not an x402 paywall |
| Market fit | 25 | AI agent teams that pay inference providers. Per-token cost control, no per-request fee, one allowlisted provider |
| Code quality | 20 | Rust tests, Vitest tests, typed boundaries, small modules, honest limits section |

## Milestones

- [x] Repo, site copy, dashboard shell, gateway skeleton, metering tests.
- [ ] Contract: policy channel, unit tests covering budget, payee, refund, replay.
- [ ] Testnet deploy: token, channel, gateway env.
- [ ] Gateway: MPP session route, metering, stream store, close.
- [ ] Demo agent and live dashboard stream.
- [ ] Judge kit: proof table, limits, `llms.txt`, 3-minute video.

## Known limits to state in the submission

- The channel contract is unaudited.
- Per-token rate is enforced by the gateway. The contract enforces the total budget and payee.
- Testnet USDC only.
- Refund delay and close rules follow the upstream channel model.
