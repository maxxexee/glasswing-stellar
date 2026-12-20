# Full Orbit plan

## Event and idea

Stellar Hacks: Full Orbit, December 14 to 29, 2026. 500 builds, 1,367 hackers, 10 prizes,
10,000 USD in XLM. Judging: working product 30, innovation 25, market fit 25, code quality 20.
Only work done in the window scores.

Full Orbit tiers: Mild, Medium, Spicy, Wild. There is no Hard tier. Wild is the top tier.

Target: the Wild idea "Pay per token. Streaming micropayments for AI inference over MPP payment
channels, metered by the second or by the token." It also covers the Medium idea "Agent wallet
with real limits".

## One sentence

Glasswing is the limits and streaming layer for x402 on Stellar: a saved agent wallet budget
and a Soroban channel where an agent streams USDC per token to one inference provider, inside
a session budget enforced on chain.

## Two layers

### 1. Limits layer

- x402 v2 HTTP quote: 402 with `PAYMENT-REQUIRED`; signed `PAYMENT-SIGNATURE` proof; failure
  `PAYMENT-RESPONSE` on payment errors.
- Agent wallet with owner-saved policy, no starter allowance, rolling 24 hour cumulative cap,
  per-payment cap, network/asset/payee allowlists, approaching-limit callbacks, and typed
  error codes matching Coinbase CDP x402 spend controls.
- Pending reservations hold the full session budget before the stream starts. Delivered tokens
  are captured once at close; the unused hold is released. Per-token vouchers do not add new
  wallet debits.
- Optional durable JSON spend ledger (`X402_SPEND_STORE_PATH`) with atomic replace.
- On-chain hard cap: Soroban channel `max_amount`, fixed payee, fixed token.
- Read-only `/api/x402/wallet` summary. The agent cannot raise its own limit.

### 2. Streaming layer

- One Stellar MPP channel session, one cumulative ed25519 `chancmmt` commitment per token,
  one settlement per session.
- SSE stream with live meter, protocol trace, walk away mid-answer, receipt.
- x402 scheme `glasswing-channel` with `extra.settlementModel = "batch-settlement"`. The
  flow matches the official batch model (prepaid channel deposit, cumulative vouchers, one
  claim) but is custom to Glasswing on Stellar.
- Honest demo labels: scripted tokens, simulated close, simulated settlement mode.

## What the demo does today

1. Terminal calls `GET /api/demo/stream?presetId=...`; server reserves the session budget from
   the demo agent wallet, sends 402 challenge terms, and streams SSE.
2. External agents can use the real x402 flow: `GET /api/x402/stream?presetId=...` returns
   402 with `PAYMENT-REQUIRED`. A signed `PAYMENT-SIGNATURE` opens the SSE stream after quote,
   signature, wallet policy, and reservation checks.
3. For each token, the gateway signs a new cumulative `chancmmt` commitment, verifies it,
   records it, and sends the token plus updated meter values.
4. If the next token would pass the budget, the engine stops and closes the session.
5. If the client aborts, the server settles with the latest commitment for delivered tokens
   only, captures that spend, and releases the rest of the reservation.
6. The receipt shows tokens delivered, USDC paid, USDC left, the latest signature, and a
   SIMULATED CLOSE tag until the contract is deployed.
7. The Agent wallet limits panel shows saved limit, per-payment cap, spent, pending, remaining,
   allowed network, allowed payee, and ledger rows.

## Architecture

```
site/                 landing, sign-in, standalone dashboard (static)
frontend/             React dashboard under /app
  src/api/            typed client and SSE reader
  src/pages/          ChannelsPage, ChannelPage, TerminalPage, useTerminal
  src/ui/             MeterPanel, LimitsPanel, TracePanel, ReceiptPanel, PresetPicker, ModeBanner
server/               Express gateway
  src/x402/types.ts       limits types, official error codes, x402 payload types
  src/x402/policy.ts      spend control parsing, allowlists, per-payment/timeout checks
  src/x402/spendTracker.ts reservations, rolling ledger, capture/release
  src/x402/spendStore.ts  in-memory and JSON durable ledger
  src/x402/wallet.ts      AgentWallet, no starter allowance, registry, thresholds
  src/x402/protocol.ts    x402 v2 headers, payment payload, open intent sign/verify
  src/x402/challenges.ts  single-use 5 minute quotes
  src/x402/service.ts     quote/open/finalize orchestration, wallet view
  src/x402Routes.ts       /api/x402/stream, /api/x402/wallet
  src/demoStream.ts       generic metered SSE runner with abort settle
  src/demoRoutes.ts       demo stream and session routes using the same wallet limits
  src/commitment.ts       chancmmt XDR encode/decode and ed25519 sign/verify
  src/meteredSession.ts   pure session state machine, one commitment per token
  src/demoService.ts      in-memory channel, session, and row storage
  src/scriptedSource.ts   scripted prompt presets (replace with a model adapter)
contracts/
  glasswing-channel/   Soroban channel with session budget (fork)
docs/                  rubric map, x402 spec, official research, plan
```

## Contract design

Fork of `stellar-experimental/one-way-channel` (Apache-2.0, unaudited), built with
soroban-sdk 30.1.0. Keeps upstream ABI and storage keys for `@stellar/mpp` channel mode.

- Constructor: `(token, from, commitment_key, to, amount, max_amount, refund_waiting_period)`.
- `max_amount` is the session budget. Fixed at open, independent from the deposit.
- `settle` and `close` reject any commitment above `max_amount` with
  `Error::CommitmentExceedsBudget` (code 5).
- `max_amount()` getter and `max_amount` field in the `Open` event.
- Owner keeps `close_start` and `refund`. Payee keeps `settle` and `close`.
- Commitments bind domain `chancmmt`, network id, channel address, and cumulative amount.

## Structure adopted from official x402 and Base

See `docs/BASE-RESEARCH.md` and `docs/X402-LIMITS.md`.

- From official Coinbase CDP x402 spend controls: cap and allowlist fields, default 80%/95%
  thresholds, 3600 second timeout ceiling, typed error codes, durable store seam.
- From Wallet MCP agent wallet: dedicated agent wallet, no starter allowance, rolling 24 hour
  shared budget, pending reservations, prepaid-channel deposit counts once, voucher-only steps
  do not create another outflow, read-only limit updates.
- From Base Spend Permissions: on-chain allowance concept. Glasswing currently enforces the
  session cap on chain and the rolling period off chain.
- From x402 v2 transport: `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`.
- From x402-stream prior art: live meter, protocol trace, walk away, receipt, simulation
  labels. No tranche on Stellar because commitments are free off-chain signatures.

## Rubric map

See `docs/DORAHACKS.md` for the full table, judge path, and proof rows.

| Criterion | Points | Proof |
| --- | --- | --- |
| Working product | 30 | x402 402 quote and signed stream, wallet limits panel, demo terminal, 49 server tests, 31 contract tests. Testnet deploy still missing. |
| Innovation | 25 | Per-token MPP commitments plus official-style x402 limits and on-chain session budget. No tranche. |
| Market fit | 25 | AI agent operators paying inference providers with hard cost caps and visible limits. |
| Code quality | 20 | Pure core, typed boundaries, clippy clean, 49 server tests, slop check, honest limits, llms.txt. |

## Milestones

- [x] Repo, site copy for Stellar, dashboard, gateway skeleton.
- [x] Channel contract fork with `max_amount` policy, 31 tests, clippy clean.
- [x] Commitment encoder, session engine, SSE demo, walk away, budget cap, 29 tests.
- [x] Stellar-native dashboard: channels, live terminal, meter, trace, receipt.
- [x] Official x402 spend controls and agent wallet structure, 20 new server tests.
- [x] x402 v2 quote, signed payment payload, paid stream, wallet limits endpoint and panel.
- [ ] Testnet deploy: USDC SAC, channel contract, real close transaction and success
      `PAYMENT-RESPONSE`.
- [ ] Wire gateway to chain for real `close` and explorer links.
- [ ] Period-based on-chain spend permission to back the rolling window.
- [ ] Replace scripted source with an optional real model adapter.
- [ ] Public URL, demo video, BUIDL page, filled proof table.

## Deploy next

1. Install Stellar CLI 30.x.
2. Build wasm: `stellar contract build --manifest-path contracts/glasswing-channel/Cargo.toml`.
3. Fund a testnet deployer with friendbot.
4. Deploy channel with testnet USDC SAC and `max_amount = 200000` (0.02 USDC), depositing at
   least 0.02 USDC.
5. Set `CHANNEL_CONTRACT`, `MERCHANT_ADDRESS`, `COMMITMENT_PUBLIC_KEY` in `server/.env`.
6. Add a `closeWithLatestCommitment` path to the gateway, record the transaction hash, emit a
   successful `PAYMENT-RESPONSE` header, and switch the receipt to `mode: "onchain"`.

## Known limits

- Contract is unaudited.
- Close is simulated in the demo.
- Tokens are scripted, not live inference.
- Session storage is in memory. Optional wallet spend ledger persists to JSON for one writer.
- Wallet sign-in is not wired.
- Rolling period limit is off chain.
- x402 scheme is custom to Glasswing.
- Demo wallet is server configured and server held.
