# Glasswing

x402 payments for AI agents on Stellar. Buy a fixed price item with one 402 payment, or
stream USDC per token or per second to one inference provider through a Stellar payment
channel with a session budget fixed in a Soroban contract.

An agent wallet has a saved rolling spending limit. The gateway checks x402 spend controls
before each payment and reserves the session budget before a stream starts. Each delivered
token or metered second gets a new cumulative ed25519 commitment signed off chain. On close
or walk away, the gateway settles only the delivered units on chain, and the contract caps
total settlement in USDC.

## Product story

AI agents now buy small pieces of work: one answer, one image, one lookup. Most payment
rails ask for a card on file or a prepaid account. A wrong or cut off answer still costs
the full price.

Glasswing gives an agent a wallet with a saved budget and two ways to pay. A fixed price
item takes one 402 payment. A long answer streams USDC per token or per second, and the
agent can walk away at any point. The agent pays only for what arrived. The rest of the
session budget stays in the channel for the next run.

The hard cap lives in a Soroban contract. The agent signs an off-chain proof for each
delivered token or second. At close the provider claims the latest proof on chain, and
the contract rejects any claim above the session budget. The wallet layer adds a rolling
24 hour limit, a per-payment cap, and payee allowlists, so a runaway agent cannot drain
the wallet.

Who pays: an agent operator funds one channel to one model provider and sets the caps.
Who gets paid: the provider claims delivered units at each close.

### Plans

The landing page lists four hosted plans. They are a starting price position, not billed
today. The only live charge is the contract fee on the testnet channel (25 bps to the
owner address).

| Plan | Price | Settlement fee | Who it is for |
| --- | --- | --- | --- |
| Sandbox | $0 | 0 bps | One vault on testnet, to try the flow |
| Flight | $49 / month | 25 bps | A single operator: a few channels, alerts, webhooks, 90 days of history |
| Squadron | $199 / month | 15 bps | A small team: more channels, five seats with roles, one year of history, audit export |
| Sovereign | from $1,500 / month, billed yearly | 0 to 10 bps | Own deployment, own indexer, named contact |

Plan limits such as channel count are a billing gate in front of the API, not an on-chain
rule. The session budget and allowlist are contract rules, so no plan can raise them.
Not built yet: seats and roles, email alerts, webhooks, audit export, private indexer, and
subscription billing. See `docs/FEES.md` for the fee math.

Built for Stellar Hacks: Full Orbit (December 14 to 29, 2026), Wild idea "Pay per token".
It also fits the Medium idea "Agent wallet with real limits".

## Live

- Landing page: https://glasswing.run
- Demo video (2:30): https://youtu.be/R2AKFfhdOoA
- Dashboard: https://glasswing.run/app/
- Stream terminal: https://glasswing.run/app/#/terminal
- Pay once page: https://glasswing.run/app/#/paywall
- Sign in: https://glasswing.run/signin.html
- API health: https://glasswing-stellar-api.brimble.app/api/health
- Contract explorer: https://stellar.expert/explorer/testnet/contract/CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED

## Try it in 90 seconds

No wallet, no API key, and no funds are needed for the demo.

1. Open the stream terminal at https://glasswing.run/app/#/terminal. Type your own
   question in "Ask the live model anything" and press Ask live model. The deployed gateway
   streams the model answer token by token, signs one proof per token, and settles the
   close on testnet. Watch the live meter, the stream, the payment trace, and the receipt.
   The proof strip updates Latest settlement with the transaction link.
2. Press Walk away mid-answer. The receipt pays only for the tokens that arrived, and the
   unused part of the session budget is released.
3. Press New run. Leave the prompt empty, switch to Per second, pick "Long answer: hit the
   cap", and press Start stream. The stream stops at 5 seconds and 0.02 USDC. In Per token
   mode the same preset stops at 200 tokens and 0.02 USDC.
4. Open the channel page to see every recorded payment signature, both prices, the item
   price, item rows, and the channel policy. The Agent wallet limits panel shows the saved
   rolling limit, per-payment cap, spent, pending, remaining, allowed network, and payee.
5. Open the Pay once page at https://glasswing.run/app/#/paywall and press Pay once. The
   page requests a 402 quote, the demo agent wallet signs that quote, and the page retries
   with `PAYMENT-SIGNATURE`. The trace shows the 402 quote, the signed proof, and the paid
   delivery. The item appears with a receipt, and the wallet ledger gains one 0.002 USDC
   row.
6. Optional: open the sign-in page and connect Varial, xBull, Albedo, or LOBSTR. The wallet
   signs a one-time challenge and the gateway returns a session bound to that address.

For the local judge path and the proof table, see `docs/DORAHACKS.md`.

## Rubric map

| Criterion | Points | Evidence a judge can check |
| --- | --- | --- |
| Working product | 30 | Live dashboard and API links above. `npm test` in `server/`: 109 passed. `npm run check:live`: health, demo stream, signed x402 item flow, x402 quote, signed x402 stream, replay rejection, and 4 Horizon confirmations. Contract deploy at `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED` with 25 bps fee terms, policy caps, session key controls, and a recovery role. Stream closes and item purchases settle on chain. |
| Innovation | 25 | Per-token or per-second metering over Stellar MPP channel commitments with an on-chain session budget, plus x402 v2 spend controls, wallet reservations, and x402 headers. The fixed price paywall is the base x402 path. |
| Market fit | 25 | Metered inference billing for agents: per-token and per-second modes, saved rolling wallet budget, one allowlisted payee, contract-only owner refund path, and read-only wallet limits. AI agent operators can cap spend per payment and per window. |
| Code quality | 20 | Pure core and typed boundaries. 43 Rust tests, clippy clean, 109 Vitest tests, server and frontend typecheck clean, frontend build clean. `slop_check.py` on changed source and docs files: 0 errors. Limits section and `llms.txt`. |

## What works now

Verified on 2026-12-23:

- `contracts/glasswing-channel`: Soroban channel with `max_amount` plus a `PolicyConfig`
  with per-payment cap, fixed-period cap and bucket state, merchant cap, one-entry allowlist,
  session key expiry and revoke, delayed recovery role, and operator fee accrual and sweep.
  `cargo test`: 43 passed. Clippy clean. Live testnet deployment:
  `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED` (10 USDC deposit, 1 USDC session budget, 25 bps fee to the owner address,
  1 USDC fee sweep threshold, 1 USDC per-payment, period, and merchant caps, recovery role
  `GCDQVYOZHG3IB62RU544YKRE7T6MYND5H5MRDPNQYVJD2NN4IAM67HPY`, 1000 ledger recovery delay).
  Deploy ledger 6383364:
  https://stellar.expert/explorer/testnet/tx/2fc6e4b8da70360554fb9bbd568449b288809fc0386e8b2e90b2a2be45f75da9
  See `docs/FEES.md`.
- `server/`: Express gateway with three layers plus merchant and relay routes (`npm test`: 109
  passed in 16 files;
  `npm run typecheck` clean; `npm run check:live` passes against the deployed API):
  - **Paywall layer:** lists fixed price items at 0.002 USDC and serves the base x402 flow:
    402 quote for the exact price, signed item proof, one wallet debit, item delivery, and a
    success `PAYMENT-RESPONSE` header with the receipt settlement mode, transaction hash, and
    full receipt. The Pay once page runs 402 quote, quote-bound demo-wallet signer, and
    signed retry through this route.
  - **Streaming layer:** accepts a preset or a custom live prompt (`presetId=custom` plus
    `prompt`, 1 to 500 characters). Model output streams natively over SSE on the deployed
    gateway. Token mode splits the answer with the GPT o200k_base tokenizer as tokens arrive
    and bills one proof per real token. Second mode with the live model bills one unit per
    started wall-clock second that delivers output; scripted presets stay at 25 tokens per
    second. The gateway signs a real ed25519 `chancmmt` commitment for every delivered token
    or metered second, verifies it, enforces the budget, streams SSE events, settles delivered units on
    walk away, and calls the channel contract `settle` at close with the latest cumulative
    commitment when `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set. Without them the
    close stays simulated. Testnet settle transactions through the gateway are listed in
    `docs/DORAHACKS.md`.
  - **Limits layer:** `server/src/x402/` enforces x402 v2 spend controls: per-payment cap,
    rolling cumulative cap, network, asset, and payee allowlists, approaching-limit
    callbacks, typed error codes, an agent wallet with pending reservations, a read-only
    limits view, and an optional durable JSON ledger.
  - **Sign-in:** `POST /api/auth/challenge` issues a one-time nonce message;
    `POST /api/auth/verify` verifies the wallet signature and returns a gateway session whose
    wallet policy is bound to the signed address.
  - **Merchant records and chat:** `GET /api/merchants` lists records whose pay-to Stellar key signed the record. `POST /api/merchants` verifies the proof before storing. `POST /api/chat` finds a merchant by name, runs the real 402 quote, demo wallet proof, and signed retry flow, and returns the receipt and item. `POST /api/relay/fee-bump` wraps one signed Soroban contract call in a fee-bump transaction when `FEE_BUMP_SECRET_KEY` is set.
  - **Dashboard presence:** the dashboard sends a heartbeat every 500 ms. Heartbeat-gated
    demo streams stop and settle delivered units when the browser disappears or stops sending
    heartbeats, even when a proxy keeps the origin connection open.
- `frontend/`: Stellar-native dashboard under `/app/` at `https://glasswing.run/app/`:
  channels list, Pay once page for fixed price items using the real 402 quote, demo-wallet
  sign, and signed retry flow, Merchant chat page for signed merchant records and 402
  delivery, live terminal with a custom live prompt box and reproducible presets,
  per-token or per-second metering, live meter, wallet spending limits panel, payment trace,
  receipt, live proof strip with contract, latest settlement transaction, and a copyable
  agent quote command, channel detail with payment activity, and a fee model card. Uses
  bundled fonts, plain labels, an interactive 8-step walkthrough, keyboard focus, a skip
  link, mobile layout, loading states, and retry actions. `npm run build` passes.
- `site/`: landing and sign-in pages for Stellar and MPP. Sign-in connects Varial, xBull,
  Albedo, and LOBSTR, signs the gateway nonce, and stores the gateway session and
  address-bound policy locally.
- Brimble deployment: static site on `https://glasswing.run`; API on
  `https://glasswing-stellar-api.brimble.app` with a 10 GB persistent disk at `/data` for
  `DEMO_STATE_PATH=/data/demo-state.json` and
  `X402_SPEND_STORE_PATH=/data/x402-spend.json`. State survived a restart and redeploy.
- Live model output is configured through `MODEL_BASE_URL`, `MODEL_API_KEY`, and
  `MODEL_NAME` on the deployed API.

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

The local demo needs no wallet, API key, or funds. Copy `server/.env.example` to
`server/.env` only for testnet settlement, model output, or custom signing keys. Never commit
secrets. Core environment settings:

- Meter and item prices and timing: `PRICE_PER_TOKEN_USDC` (default `0.0001`),
  `PRICE_PER_SECOND_USDC` (default `0.004`), `PRICE_PER_ITEM_USDC` (default `0.002`),
  `DEMO_SECOND_INTERVAL_MS` (default `1000`), and `DEMO_TOKENS_PER_SECOND` (default `25`,
  scripted preset pacing).
- `X402_MAX_PER_PAYMENT_USDC`: per-payment cap. Default is `DEMO_BUDGET_USDC`.
- `X402_MAX_CUMULATIVE_USDC`: saved rolling wallet limit. Default `1`.
- `X402_MAX_CUMULATIVE_WINDOW`: rolling window. Default `24h`.
- `X402_SPEND_STORE_PATH`: optional JSON ledger path for confirmed spend across restarts.
- `DEMO_HEARTBEAT_TIMEOUT_MS`: heartbeat timeout for stream presence. Default `1500`.
- `MODEL_BASE_URL`, `MODEL_API_KEY`, `MODEL_NAME`: optional OpenAI-compatible model adapter.

Checks:

```sh
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
cd server && npm test && npm run typecheck
cd server && npm run check:live
cd frontend && npm run build
```

The live check hits health, the live model and custom prompt flags, a heartbeat demo stream,
a custom live prompt stream, the signed x402 item flow, an x402 quote, a signed x402 stream,
replay rejection, and Horizon confirmation for each on-chain transaction. Run it before
every deploy. It needs `DEMO_COMMITMENT_SECRET` in `server/.env` or the environment.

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
  item with a success `PAYMENT-RESPONSE` header that includes the full receipt.
- The dashboard Pay once button uses that signed path. It gets the 402 quote, calls
  `POST /api/demo/item-proof` with `{ itemId, paymentId }` so the server-held demo agent
  wallet signs that exact active quote, then retries `GET /api/x402/item` with
  `PAYMENT-SIGNATURE`.
- `POST /api/demo/item` with `{ "itemId": "..." }` is the trusted API-only demo path. It
  uses the same wallet limits without an HTTP proof. Each purchase adds one ledger row and
  one channel activity row with billing mode `item`.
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
- A wallet must have an owner-saved policy before first use. There is no starter allowance.
- Optional `X402_SPEND_STORE_PATH` persists confirmed entries with an atomic file replace.
  It assumes one writer process. Active stream sessions live in memory. Brimble runs one
  instance for this service because `brimble.toml` mounts a persistent disk at `/data`
  (Brimble scaling doc, https://paper.brimble.io/scaling/overview: a project with a disk
  runs one instance). Self-hosted replicas need a shared session and ledger store.

Details and error codes: `docs/X402-LIMITS.md`.

## What the dashboard shows

Pay once page (`#/paywall`):

1. Pick one of two pre-made demo items: an SVG flow diagram or a JSON header reference.
2. Press Pay once. The page gets the 402 fixed price quote, asks the demo agent wallet to
   sign that quote, and retries with `PAYMENT-SIGNATURE`. The trace shows the 402 fixed
   price request, the signed proof, and the paid delivery. The item appears with a receipt,
   and the wallet ledger gains one 0.002 USDC row.

Stream terminal (`#/terminal`):

1. On first visit, an 8-step interactive walkthrough dims the page, spotlights the control a
   user needs, and explains what it does. The highlighted control stays clickable. Skip
   tour, Esc, Back, Next, and Done work. "How it works" opens the tour again.
2. Type a question and press Ask live model, or leave it empty, pick Per token or Per
   second, pick a preset, and press Start stream. The proof strip shows the live contract,
   the latest settlement transaction, and a copyable agent 402 command.
3. Token mode costs 0.0001 USDC per real token and caps at 200 tokens for 0.02 USDC. Second
   mode costs 0.004 USDC per second and caps at 5 seconds for 0.02 USDC. Scripted presets
   deliver 25 tokens per second; the live model bills real elapsed seconds. A short scripted
   answer takes 4 seconds and costs 0.016 USDC.
4. Each token or second arrives with a new cumulative commitment. The meter shows USDC
   committed, USDC left against the 0.02 USDC budget, and units delivered against the limit.
5. The Agent wallet limits card shows the rolling 24h saved limit, per-payment cap, spent,
   pending holds, remaining budget, allowed network, allowed payee, and ledger row count.
6. Pick "Long answer: hit the cap": token mode stops at 200 tokens and 0.02 USDC; second
   mode stops at 5 seconds and 0.02 USDC.
7. Press Walk away mid-answer and the receipt pays only for tokens or seconds that arrived.
8. Open the channel page to see every recorded payment signature, both prices, the item
   price, item rows, and the channel policy.

## Known limits

- The live model uses a free keyless endpoint. Use a keyed provider in production.
- Token counts use the GPT o200k_base tokenizer. A model from another family can use a
  different tokenizer, so its own token count can differ slightly from the count billed here.
- The x402 scheme `glasswing-channel` is custom. Standard x402 Stellar clients need scheme
  registration for it.
- The deployed testnet channel was built before the recovery role clear on claim. The fix is
  in source for the next deployment.
- Active streams live in memory and end on restart. Settled sessions, receipts, rows, and the
  wallet ledger persist.
- Per-token and per-second prices check in the gateway before each signature. The contract
  enforces the total budget and fixed caps. The gateway has no refund signing key, and no live
  refund has been run.
- Rolling 24 hour wallet limits live off chain. The contract enforces fixed period caps.
- Custom merchant records live in memory and reset on restart. The fee relay has no auth or
  rate limit, and is off without `FEE_BUMP_SECRET_KEY`.
- A stream close or item purchase without `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` is
  marked `SIMULATED CLOSE`.
- The demo agent wallet policy is held by the server.

Full rubric map, proof table, and the 90 second judge path: `docs/DORAHACKS.md`.
Submission page copy: `docs/BUIDL.md`.
x402 limits and protocol spec: `docs/X402-LIMITS.md`.
Fee model and deployment status: `docs/FEES.md`.
Protocol references: `docs/BASE-RESEARCH.md`.
A short machine-readable index for AI reviewers: `llms.txt`.

## Layout

```
site/        Landing page and sign-in page (static HTML), built dashboard under app/
frontend/    Dashboard (React, Vite, served under /app)
server/      Gateway (Express, TypeScript, @stellar/mpp peers, Stellar SDK)
  src/x402/  Spend controls, agent wallet, reservations, durable ledger, x402 v2 protocol
contracts/   Soroban channel contract (Rust, soroban-sdk 30)
docs/        Plan, rubric map, x402 spec, protocol research, brand
```

## Limits and streaming design

The agent wallet enforces spend controls before each payment: a per-payment cap, a rolling
24 hour cumulative cap, network, asset, and payee allowlists, 80% and 95% approaching-limit
callbacks, an optional durable ledger, and typed error codes. Pending operations reserve the
full session budget before a stream starts. A wallet with no saved policy is refused, and the
limits view is read-only.

Streaming uses the x402 v2 `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, and `PAYMENT-RESPONSE`
headers. A stream starts with a 402 challenge, shows a live meter and protocol trace, accepts
walk away mid-answer, and sends one receipt with one settlement per session.

The Soroban channel enforces the hard cap on chain: one payee, one token, and a session
`max_amount` fixed at open. The owner keeps `close_start` and `refund`. The payee keeps
`settle` and `close`. A commitment above `max_amount` is rejected.

Protocol references: `docs/BASE-RESEARCH.md`.

## License

MIT. Full text is in `LICENSE`. `contracts/glasswing-channel` uses Apache-2.0; its license
text is in `contracts/glasswing-channel/LICENSE` and its notice is in
`contracts/glasswing-channel/NOTICE`.
