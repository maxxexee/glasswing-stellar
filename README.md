# Glasswing

x402 payments for AI agents on Stellar: fixed price items plus metered streams.

Glasswing covers the base x402 loop for one fixed price item and the metered case for
inference. An agent wallet has a saved rolling spending limit. It can buy a pre-made item
for one price, or open a Stellar payment channel with one allowlisted inference provider and
a session budget fixed in a Soroban contract, then pay per delivered token or per metered
second by signing cumulative commitments off chain. The gateway checks x402 spend controls
before each payment, reserves the session budget, and the contract caps total settlement in
USDC.

Built for Stellar Hacks: Full Orbit (December 14 to 29, 2026), Wild idea "Pay per token".

## Status

Working now, verified on 2026-12-21:

- `contracts/glasswing-channel`: fork of `stellar-experimental/one-way-channel` with a
  `max_amount` session budget. `cargo test`: 31 passed. Clippy clean. Deployed to testnet at
  `CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT` (10 USDC deposit, 1 USDC
  session budget). The contract is unaudited.
- `server/`: Express gateway with three layers (`npm test`: 76 passed; `npm run typecheck`
  clean):
  - **Paywall layer:** lists fixed price items at 0.002 USDC and serves the base x402 flow:
    402 quote for the exact price, signed item proof, one wallet debit, item delivery, and a
    success `PAYMENT-RESPONSE` header with the receipt settlement mode and transaction hash.
  - **Streaming layer:** signs a real ed25519 `chancmmt` commitment for every delivered token
    or metered second, verifies it, enforces the budget, streams SSE events, settles
    delivered units on walk away, and calls the channel contract `settle` at close with the
    latest cumulative commitment when `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set.
    Without them the close stays simulated. Testnet settle transactions through the gateway
    are listed in `docs/DORAHACKS.md`.
  - **Limits layer:** `server/src/x402/` implements the official Coinbase CDP-style
    `SpendControls` fields and error codes, an agent wallet with a saved rolling budget and
    pending reservations, read-only limits view, optional durable JSON ledger, and an x402 v2
    402 quote plus signed payment proof flow.
- `frontend/`: Stellar-native dashboard under `/app/`: channels list, Pay once page for
  fixed price items, live demo with per-token or per-second metering, preset prompts, live
  meter, wallet spending limits panel, payment trace, receipt, and channel detail with
  payment activity. Uses bundled fonts, plain labels, an interactive 7-step walkthrough
  (dimmed backdrop, spotlight on the control, Skip, Esc, Back and Next), keyboard focus, a
  skip link, mobile layout, loading states, and retry actions. `npm run build` passes.
  Standalone preview `site/dashboard.html` is rebuilt (420 KB) and marks itself "Preview
  mode".
- `site/`: landing and sign-in pages rewritten for Stellar and MPP. No Cardano code.

Not done yet:

- Paywall item purchase and stream close settle on chain through the same channel when
  `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set. Without those variables both are
  marked simulated.
- The x402 paid stream sends its close settlement in a `PAYMENT-RESPONSE` HTTP trailer after
  the final SSE receipt. A normal stream close adds the trailer; an aborted stream cannot.
  Node `fetch` does not expose HTTP trailers, so the final SSE receipt carries the same
  settlement for browser clients.
- Demo output is scripted unless `MODEL_BASE_URL` and `MODEL_API_KEY` point at an
  OpenAI-compatible chat completions endpoint. Second mode uses a 1 second timer and 25
  words per second from the selected source.
- `site/signin.html` connects Varial, xBull, Albedo, and LOBSTR through their browser APIs
  and stores the public key in the browser. It does not sign a login challenge, and the
  gateway does not issue a session.
- The x402 scheme `glasswing-channel` is Glasswing's custom channel scheme, modeled on the
  official `batch-settlement` flow. It is not the official EVM contract and not the official
  `@x402/stellar` `exact` scheme.
- Settled sessions, receipts, rows, and the channel total can persist with
  `DEMO_STATE_PATH`. Active streams are not persisted. Without that variable everything
  resets on restart. On the first session after a restart the gateway reads the channel's
  on-chain withdrawn total, so cumulative claims stay valid on the same channel. The wallet
  ledger can persist across restarts with `X402_SPEND_STORE_PATH`.
- The demo agent wallet policy is configured by the gateway operator and held by the server.

Full rubric map, proof table, and the 90 second judge path: `docs/DORAHACKS.md`.
x402 limits and protocol spec: `docs/X402-LIMITS.md`.
Official sources and mapping: `docs/BASE-RESEARCH.md`.
A short machine-readable index for AI reviewers: `llms.txt`.

## How to run

Needs Node 22 or newer. Rust 1.85+ for the contract. Paths are from the repository root.

```sh
cd server && npm ci && npm start
# Gateway and demo stream on http://127.0.0.1:4000
```

```sh
cd frontend && npm ci && npm run dev
# Dashboard on http://127.0.0.1:5173/app/
# Live terminal on http://127.0.0.1:5173/app/#/terminal
```

Static pages:

```sh
npx --yes serve site -l 8080
# http://127.0.0.1:8080/index.html
# http://127.0.0.1:8080/signin.html
```

No wallet, no API key, and no funds are needed for the terminal demo.

Core environment variables are in `server/.env.example`. Copy to `server/.env` after the testnet
deploy. Never commit secrets. x402 limit settings:

- Meter and item prices and timing: `PRICE_PER_TOKEN_USDC` (default `0.0001`),
  `PRICE_PER_SECOND_USDC` (default `0.004`), `PRICE_PER_ITEM_USDC` (default `0.002`),
  `DEMO_SECOND_INTERVAL_MS` (default `1000`), and `DEMO_WORDS_PER_SECOND` (default `25`).
- `X402_MAX_PER_PAYMENT_USDC`: per-payment cap. Default is `DEMO_BUDGET_USDC`.
- `X402_MAX_CUMULATIVE_USDC`: saved rolling wallet limit. Default `1`.
- `X402_MAX_CUMULATIVE_WINDOW`: rolling window. Default `24h`.
- `X402_SPEND_STORE_PATH`: optional JSON ledger path for confirmed spend across restarts.

Checks:

```sh
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
cd server && npm test && npm run typecheck
cd frontend && npm run build
```

## x402 payment paths

Glasswing's paywall is the base x402 flow: one fixed price, one signed proof, one delivery.
Streaming is the metered extension for longer work.

- `GET /api/x402/items` lists two pre-made demo items (an SVG image and a JSON reference) at
  `PRICE_PER_ITEM_USDC` (default 0.002 USDC).
- `GET /api/x402/item?itemId=...` without payment returns HTTP 402 with a base64
  `PAYMENT-REQUIRED` header. The quoted `amount` is the exact item price and
  `extra.delivery` is `"single"`.
- A client sends `PAYMENT-SIGNATURE` with a signed `stellar-channel-open` payload and a
  `glasswing.x402.item.open.v1` signature. The server checks quote, expiry, single-use
  `paymentId`, signature, and wallet limits, charges the fixed price once, and returns the
  item with a success `PAYMENT-RESPONSE` header.
- `POST /api/demo/item` with `{ "itemId": "..." }` is the trusted demo path. It uses the
  same wallet limits without an HTTP proof. Each purchase adds one ledger row and one channel
  activity row with billing mode `item`.
- `GET /api/x402/stream?presetId=explain` without payment returns HTTP 402 with a base64
  `PAYMENT-REQUIRED` header. Add `&billingMode=second` for per-second terms. The quote sets
  scheme `glasswing-channel`, CAIP-2 network `stellar:testnet`, testnet USDC SAC, session
  budget as `amount`, and channel plus meter terms in `extra`.
- A client sends `PAYMENT-SIGNATURE` with a signed `stellar-channel-open` payload. The server
  verifies the quote, expiry, single-use `paymentId`, signature, wallet policy, allowlists,
  per-payment cap, and rolling cumulative limit. The full session budget is reserved before
  the stream starts.
- On close or walk away, delivered tokens or seconds are captured once and the unused hold
  is released. Per-token or per-second commitments do not create extra wallet debits.
- `GET /api/x402/wallet` is read-only. It returns the saved limit, window, per-payment cap,
  allowlists, spent, pending, remaining, and recent ledger rows.
- The demo stream path `/api/demo/stream` uses the same wallet limits without an HTTP proof.
  It accepts `billingMode=token` (default) or `billingMode=second`.
- A wallet with no owner-saved policy is refused. There is no starter allowance.
- Optional `X402_SPEND_STORE_PATH` persists confirmed entries with an atomic file replace.
  It assumes one writer process.

Details and error codes: `docs/X402-LIMITS.md`.

## What the dashboard shows

Pay once page (`#/paywall`):

1. Pick one of two pre-made demo items: an SVG flow diagram or a JSON header reference.
2. Press Pay once. The trace shows the 402 fixed price request, the signed proof, and the
   paid delivery. The item appears with a receipt, and the wallet ledger gains one 0.002 USDC
   row.

Stream terminal (`#/terminal`):

1. On first visit, a 7-step interactive walkthrough dims the page, spotlights the control a
   user needs, and explains what it does. The highlighted control stays clickable. Skip
   tour, Esc, Back, Next, and Done work. "How it works" opens the tour again.
2. Pick Per token or Per second, pick a prompt, and press Start stream.
3. Token mode costs 0.0001 USDC per token and caps at 200 tokens for 0.02 USDC. Second mode
   costs 0.004 USDC per second, sends 25 scripted words per second, and caps at 5 seconds
   for 0.02 USDC. A short answer takes 4 seconds and costs 0.016 USDC.
4. Each token or second arrives with a new cumulative commitment. The meter shows USDC
   committed, USDC left against the 0.02 USDC budget, and units delivered against the limit.
5. The Agent wallet limits card shows the rolling 24h saved limit, per-payment cap, spent,
   pending holds, remaining budget, allowed network, allowed payee, and ledger row count.
6. Pick "Long answer: hit the cap": token mode stops at 200 tokens and 0.02 USDC; second
   mode stops at 5 seconds and 0.02 USDC.
7. Press Walk away mid-answer and the receipt pays only for tokens or seconds that arrived.
8. Open the channel page to see every recorded payment signature, both prices, the item
   price, item rows, and the channel policy.

## Layout

```
site/        Landing page and sign-in page (static HTML), standalone dashboard preview
frontend/    Dashboard (React, Vite, served under /app)
server/      Gateway (Express, TypeScript, @stellar/mpp peers, Stellar SDK)
  src/x402/  Spend controls, agent wallet, reservations, durable ledger, x402 v2 protocol
contracts/   Soroban channel contract (Rust, soroban-sdk 30)
docs/        Plan, rubric map, x402 spec, official research, brand
```

## Base and x402 prior art

The limits structure follows official Coinbase CDP x402 spend controls (per-payment cap,
cumulative cap, rolling window, allowlists, approaching-limit callbacks, durable `SpendStore`,
machine-readable error codes), Wallet MCP agent wallet rules (no starter allowance, rolling
24 hour budget shared across clients, pending reservations, prepaid-channel deposit counts
once, vouchers do not create another outflow, read-only limit updates), and Base Spend
Permissions (allowance, spender, token, period, start, end). The streaming UX follows Base
`x402-stream`: 402 challenge, live meter, protocol trace, walk away mid-answer, receipt, one
settlement per session, and honest simulation labels. Details and source links:
`docs/BASE-RESEARCH.md`.

## Limits

- Testnet only. No real funds.
- The paywall items are pre-made demo content, not live generated media.
- The channel contract is unaudited, and so is the upstream one-way channel.
- Per-token or per-second pricing is enforced by the gateway before each signature. The
  contract enforces the total budget, one payee, and the owner refund path.
- Rolling 24 hour wallet limits live off chain in the gateway today. Period-based on-chain
  spend permissions are future work.
- The streaming close and the paywall item purchase are on chain on testnet when
  `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set. A gateway without those variables
  marks both closes `SIMULATED CLOSE`.
- Demo tokens come from the scripted presets in `server/src/scriptedSource.ts`, or from the
  optional model adapter in `server/src/modelSource.ts` when `MODEL_BASE_URL` and
  `MODEL_API_KEY` are set.
- The x402 scheme is custom to Glasswing. A standard x402 Stellar client needs custom scheme
  registration.

## License

MIT for this repository. `contracts/glasswing-channel` is derived from
`stellar-experimental/one-way-channel` (Apache-2.0) and keeps the notice in
`contracts/glasswing-channel/NOTICE`.
