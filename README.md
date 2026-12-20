# Glasswing

x402 limits and streaming layer for AI agents on Stellar.

Glasswing gives an agent wallet a saved rolling spending limit, then opens a Stellar payment
channel with one allowlisted inference provider and a session budget fixed in a Soroban
contract. The agent pays per token by signing cumulative commitments off chain. The gateway
checks x402 spend controls before the stream, reserves the session budget, and the contract
caps total settlement in USDC.

Built for Stellar Hacks: Full Orbit (December 14 to 29, 2026), Wild idea "Pay per token".

## Status

Working now, verified locally on 2026-12-20:

- `contracts/glasswing-channel`: fork of `stellar-experimental/one-way-channel` with a
  `max_amount` session budget. `cargo test`: 31 passed. Clippy clean. Not deployed yet.
- `server/`: Express gateway with two layers:
  - **Streaming layer:** signs a real ed25519 `chancmmt` commitment for every delivered token,
    verifies it, enforces the budget, streams SSE events, settles delivered tokens on walk
    away, and marks the close SIMULATED until deploy. `npm test`: 49 passed.
  - **Limits layer:** `server/src/x402/` implements the official Coinbase CDP-style
    `SpendControls` fields and error codes, an agent wallet with a saved rolling budget and
    pending reservations, read-only limits view, optional durable JSON ledger, and an x402 v2
    402 quote plus signed payment proof flow. `npm run typecheck` is clean.
- `frontend/`: Stellar-native dashboard under `/app/`: channels list, live terminal with
  preset prompts, live meter, agent wallet limits panel, protocol trace, receipt, and channel
  detail with stream rows. `npm run build` passes. Standalone preview `site/dashboard.html`
  is rebuilt (287 KB).
- `site/`: landing and sign-in pages rewritten for Stellar and MPP. No Cardano code.

Not done yet:

- No testnet contract ID and no on-chain transaction yet. The demo close is simulated.
- Demo tokens are scripted, not live LLM inference.
- Wallet sign-in buttons on `site/signin.html` are placeholders.
- A successful `PAYMENT-RESPONSE` header waits for the real on-chain close.
- The x402 scheme `glasswing-channel` is Glasswing's custom channel scheme, modeled on the
  official `batch-settlement` flow. It is not the official EVM contract and not the official
  `@x402/stellar` `exact` scheme.
- Sessions and stream rows live in memory and reset on restart. The wallet ledger can persist
  across restarts with `X402_SPEND_STORE_PATH`.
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

## x402 limits layer

- `GET /api/x402/stream?presetId=explain` without payment returns HTTP 402 with a base64
  `PAYMENT-REQUIRED` header. The quote sets scheme `glasswing-channel`, CAIP-2 network
  `stellar:testnet`, testnet USDC SAC, session budget as `amount`, and channel terms in
  `extra`.
- A client sends `PAYMENT-SIGNATURE` with a signed `stellar-channel-open` payload. The server
  verifies the quote, expiry, single-use `paymentId`, signature, wallet policy, allowlists,
  per-payment cap, and rolling cumulative limit. The full session budget is reserved before
  the stream starts.
- On close or walk away, delivered tokens are captured once and the unused hold is released.
  Per-token commitments do not create extra wallet debits.
- `GET /api/x402/wallet` is read-only. It returns the saved limit, window, per-payment cap,
  allowlists, spent, pending, remaining, and recent ledger rows.
- The demo stream path `/api/demo/stream` uses the same wallet limits without an HTTP proof.
- A wallet with no owner-saved policy is refused. There is no starter allowance.
- Optional `X402_SPEND_STORE_PATH` persists confirmed entries with an atomic file replace.
  It assumes one writer process.

Details and error codes: `docs/X402-LIMITS.md`.

## What the terminal shows

1. Pick a prompt and press Run stream.
2. Each token arrives with a new cumulative commitment. The meter shows USDC committed,
   USDC left against the 0.02 USDC budget, and tokens delivered against the 200 token cap.
3. The Agent wallet limits card shows the rolling 24h saved limit, per-payment cap, spent,
   pending holds, remaining budget, allowed network, allowed payee, and ledger row count.
4. Pick "Long answer: hit the cap" and the gateway stops at 200 tokens and 0.02 USDC.
5. Press Walk away mid-answer and the receipt pays only for tokens that arrived.
6. Open the channel page to see every recorded commitment signature and the channel policy.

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
- The channel contract is unaudited, and so is the upstream one-way channel.
- Per-token pricing is enforced by the gateway before each signature. The contract enforces
  the total budget, one payee, and the owner refund path.
- Rolling 24 hour wallet limits live off chain in the gateway today. Period-based on-chain
  spend permissions are future work.
- Demo receipt close is simulated until the testnet deploy.
- Demo tokens come from a scripted source in `server/src/scriptedSource.ts`.
- The x402 scheme is custom to Glasswing. A standard x402 Stellar client needs custom scheme
  registration.

## License

MIT for this repository. `contracts/glasswing-channel` is derived from
`stellar-experimental/one-way-channel` (Apache-2.0) and keeps the notice in
`contracts/glasswing-channel/NOTICE`.
