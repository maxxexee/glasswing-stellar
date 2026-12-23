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

Glasswing is the x402 payment layer for agents on Stellar: the base x402 loop for fixed price
items, plus a saved agent wallet budget and a Soroban channel where an agent streams USDC
per token or per second to one inference provider, inside a session budget enforced on
chain.

## Payment paths and limits

### Base x402 paywall

- Fixed price demo items at 0.002 USDC: one 402 quote for the exact price, one signed item
  proof (`glasswing.x402.item.open.v1`), one wallet capture, one delivery.
- Success `PAYMENT-RESPONSE` carries the item receipt's `settlementMode` and the channel
  settle transaction hash. It uses the same wallet limits, ledger, and channel activity as a
  stream.
- Pre-made demo items: an SVG flow diagram and a JSON header reference.

### 1. Limits layer

- x402 v2 HTTP quote: 402 with `PAYMENT-REQUIRED`; signed `PAYMENT-SIGNATURE` proof; failure
  `PAYMENT-RESPONSE` on payment errors.
- Agent wallet with owner-saved policy, no starter allowance, rolling 24 hour cumulative cap,
  per-payment cap, network/asset/payee allowlists, approaching-limit callbacks, and typed
  error codes matching Coinbase CDP x402 spend controls.
- Pending reservations hold the full session budget before the stream starts. Delivered tokens
  or seconds are captured once at close; the unused hold is released. Meter vouchers do not
  add new wallet debits.
- Optional durable JSON spend ledger (`X402_SPEND_STORE_PATH`) with atomic replace.
- On-chain hard cap: Soroban channel `max_amount`, fixed payee, fixed token.
- Updated contract source: fixed `PolicyConfig` caps per payment, per fixed period, and per merchant, exact period state, session key expiry and revoke, delayed recovery, and operator fee accrual and sweep. The live testnet channel includes these fields.
- Read-only `/api/x402/wallet` summary. The agent cannot raise its own limit.

### 2. Streaming layer

- One Stellar MPP channel session, one cumulative ed25519 `chancmmt` commitment per token
  or metered second, one settlement per session.
- Two billing modes: per token (0.0001 USDC) and per second (0.004 USDC, 25 scripted words
  per second). Both use the same channel, budget cap, and walk away flow.
- SSE stream with live meter, protocol trace, walk away mid-answer, receipt.
- x402 scheme `glasswing-channel` with `extra.settlementModel = "batch-settlement"`. The
  flow matches the official batch model (prepaid channel deposit, cumulative vouchers, one
  claim) but is custom to Glasswing on Stellar.
- Honest labels: live model output when `MODEL_BASE_URL` and `MODEL_API_KEY` are set
  (scripted fallback otherwise), and item and stream closes that are on chain when
  `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set (simulated otherwise).

## What the demo does today

1. Paywall page loads `GET /api/x402/items`, requests `GET /api/x402/item?itemId=...` for a
   402 quote, asks the demo agent wallet to sign that quote at `POST /api/demo/item-proof`,
   and retries `GET /api/x402/item` with `PAYMENT-SIGNATURE`. The server verifies the quote,
   proof, wallet policy, and limits, settles once, delivers the item, and returns the receipt
   in `PAYMENT-RESPONSE`. `POST /api/demo/item` remains available as a trusted API-only demo
   path.
2. Terminal calls `GET /api/demo/stream?presetId=...&billingMode=token|second`, or
   `presetId=custom&prompt=...` for a live prompt; server reserves the session budget from
   the demo agent wallet, sends 402 challenge terms, and streams SSE. When a model adapter
   is configured, the gateway opens a streaming completion over SSE and pulls words as they
   arrive. Token mode signs one commitment per word; a stream of unknown length reports
   `totalTokens: null`.
3. External agents can use the real x402 flow: `GET /api/x402/stream?presetId=...` returns
   402 with `PAYMENT-REQUIRED`. Add `&billingMode=second` for per-second terms. Add
   `presetId=custom&prompt=...` to bind a live prompt into the quote and signed intent. A
   signed `PAYMENT-SIGNATURE` opens the SSE stream after quote, signature, wallet policy,
   and reservation checks.
4. For each token or metered second, the gateway signs a new cumulative `chancmmt`
   commitment, verifies it, records it, and sends the unit plus updated meter values.
5. If the next unit would pass the budget, the engine stops and closes the session.
6. If the client aborts, the server settles with the latest commitment for delivered units
   only, captures that spend, and releases the rest of the reservation.
7. The receipt shows tokens or seconds delivered, USDC paid, USDC left, the latest signature,
   and an On chain tag with the transaction hash when settlement is on chain (SIMULATED
   CLOSE otherwise).
8. The Agent wallet limits panel shows saved limit, per-payment cap, spent, pending, remaining,
   allowed network, allowed payee, and ledger rows.

The terminal first visit opens an interactive 8-step walkthrough: dimmed page, spotlight on
the target control, click-through, Skip, Esc, Back, Next, and Done. A proof strip above the
terminal shows the live contract, latest settlement transaction, and a copyable agent 402
quote command.

## Architecture

```
site/                 landing, sign-in, standalone dashboard (static)
frontend/             React dashboard under /app
  src/api/            typed client and SSE reader
  src/pages/          ChannelsPage, ChannelPage, TerminalPage, PaywallPage, useTerminal
  src/ui/             MeterPanel, LimitsPanel, TracePanel, ReceiptPanel, PresetPicker, ModeBanner, GuidedTour
server/               Express gateway
  src/x402/types.ts       limits types, official error codes, x402 payload types
  src/x402/policy.ts      spend control parsing, allowlists, per-payment/timeout checks
  src/x402/spendTracker.ts reservations, rolling ledger, capture/release
  src/x402/spendStore.ts  in-memory and JSON durable ledger
  src/x402/wallet.ts      AgentWallet, no starter allowance, registry, thresholds
  src/x402/protocol.ts    x402 v2 headers, payment payload, stream open intent sign/verify
  src/x402/itemIntent.ts  signed fixed price item open intent
  src/x402/paywall.ts     item quotes, purchase verification, capture, delivery
  src/x402/challenges.ts  single-use 5 minute stream or item quotes
  src/x402/service.ts     quote/open/finalize orchestration, wallet view
  src/paywallCatalog.ts   pre-made demo paywall items
  src/x402Routes.ts       /api/x402/items, /api/x402/item, /api/x402/stream, /api/x402/wallet
  src/demoStream.ts       generic metered SSE runner with abort settle
  src/demoRoutes.ts       demo stream and session routes using the same wallet limits
  src/commitment.ts       chancmmt XDR encode/decode and ed25519 sign/verify
  src/meteredSession.ts   pure session state machine, one commitment per token or second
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
| Working product | 30 | Base x402 paywall for fixed price items, browser 402 quote and signed retry flow, merchant chat page with signed merchant records, x402 signed stream, wallet limits panel, live terminal with custom live prompt and native model SSE streaming, per-token and per-second modes, interactive tour, proof strip, fee model card, 103 server tests, 43 contract tests. Channel contract deployed to testnet and settling stream closes and item purchases on chain. |
| Innovation | 25 | Per-token and per-second MPP commitments plus x402 spend controls and an on-chain session budget. |
| Market fit | 25 | AI agent operators paying inference providers with hard cost caps, metered by token or by second, and visible limits. |
| Code quality | 20 | Pure core, typed boundaries, clippy clean, 103 server tests, slop check, limits and fee docs, llms.txt. |

## Milestones

- [x] Repo, site copy for Stellar, dashboard, gateway skeleton.
- [x] Channel contract fork with `max_amount` policy, 31 tests, clippy clean.
- [x] Contract `PolicyConfig`: per-payment, fixed-period, merchant caps, session keys, recovery, fee accrual and sweep, 43 tests.
- [x] Commitment encoder, session engine, SSE demo, walk away, budget cap, 29 tests.
- [x] Stellar-native dashboard: channels, live terminal, meter, trace, receipt.
- [x] Official x402 spend controls and agent wallet structure, 20 new server tests.
- [x] x402 v2 quote, signed payment payload, paid stream, wallet limits endpoint and panel.
- [x] Browser Pay once flow: real 402 quote, quote-bound demo-wallet signer, signed retry,
      and receipt in `PAYMENT-RESPONSE`.
- [x] Per-second metering: mode switch, 25-word chunks per second, x402 quote and demo path,
      tests, preview rebuilt.
- [x] Base x402 fixed price paywall: item catalog, signed item intent, success header,
      dashboard page, preview, tests.
- [x] Interactive 8-step walkthrough with dimmed backdrop, spotlight, click-through, Skip.
- [x] Custom live prompt with native model SSE streaming, persisted latest proof data, and
      dashboard proof strip.
- [x] Testnet deploy: USDC SAC, channel contract at `CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT`, one real close transaction.
- [x] Wire gateway to chain for real `close` and explorer links (three testnet settles
      recorded in `docs/DORAHACKS.md`).
- [x] Paywall item purchase on chain, cumulative on the channel, with tx hash in the receipt
      and `PAYMENT-RESPONSE`.
- [x] Success `PAYMENT-RESPONSE` trailer for the paid stream close.
- [x] Deploy the `PolicyConfig` channel to testnet at `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED`.
- [x] On-chain fixed-period spend permission in contract source, tests, and live channel.
- [x] Realistic operator fee model in contract source, docs, and fee card.
- [x] Fee-bump relay route.
- [x] Signed merchant records and merchant chat delivery.
- [x] Optional OpenAI-compatible model adapter (`MODEL_BASE_URL`, `MODEL_API_KEY`).
- [x] Durable state file for settled sessions, receipts, rows, and channel total
      (`DEMO_STATE_PATH`).
- [x] Browser wallet connect on `site/signin.html` for Varial, xBull, Albedo, and LOBSTR,
      with nonce challenge signing and gateway sessions.
- [x] Public URL and filled proof table.
- [x] BUIDL page copy in `docs/BUIDL.md`.
- [x] MIT and contract Apache-2.0 license files.
- [x] Demo video recording (`demo-video/out/glasswing-demo.mp4`).
- [ ] DoraHacks project submission.

## Testnet state

- Channel contract: `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED` (deployed ledger 6383364, supersedes `CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT`).
- Deposit 10 USDC, session budget `max_amount` 1 USDC, 25 bps fee to owner address, 1 USDC sweep threshold, 1 USDC per-payment, period, and merchant caps, recovery role, testnet USDC SAC.
- Gateway variables `CHANNEL_CONTRACT`, `MERCHANT_ADDRESS`, `OWNER_ADDRESS`,
  `COMMITMENT_PUBLIC_KEY`, `MPP_SECRET_KEY`, `MERCHANT_SECRET_KEY` live in `server/.env`
  (gitignored).
- The gateway reads the channel withdrawn total on the first session after a restart, so
  cumulative claims stay valid on the same channel.
- Paywall item purchase calls the contract when configured and stays simulated without
  `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY`.

## Known limits

- Contract is unaudited.
- Stream close and paywall item purchase are on chain on testnet when configured.
- Output is scripted unless the optional model adapter is configured.
- Session storage is in memory unless `DEMO_STATE_PATH` is set. Active streams are not
  persisted. Optional wallet spend ledger persists to JSON for one writer.
- Wallet sign-in signs a one-time challenge and creates a gateway session. The API is
  verified with generated keys. Browser wallet extension UI flows are untested with a real
  extension.
- Refund is contract-only. Contract tests cover `close_start` and `refund`; the gateway has
  no owner refund signing key or refund action and no live refund was run.
- Rolling 24 hour wallet limit is off chain. The live contract adds fixed-period caps and period state.
- The fee model is fixed in `PolicyConfig`. The live channel charges 25 bps to the owner
  address, accrues fees in contract storage, and sweeps at 1 USDC. See `docs/FEES.md`.
- Custom merchant records are in memory. The fee relay has no auth or rate limit.
- The live model uses a free keyless OpenAI-compatible endpoint. The adapter supports keyed
  providers.
- x402 scheme is custom to Glasswing.
- Demo wallet is server configured and server held.
