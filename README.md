# Glasswing

Streaming payments for AI agents, capped on Stellar.

Glasswing opens a Stellar payment channel with one allowlisted inference provider and a session
budget fixed in a Soroban contract. An AI agent pays per token by signing cumulative
commitments off chain. The contract caps the total and settles in USDC when the stream closes.

Built for Stellar Hacks: Full Orbit (December 14 to 29, 2026), Wild idea "Pay per token".

## Status

Working now, verified locally on 2026-12-19:

- `contracts/glasswing-channel`: fork of `stellar-experimental/one-way-channel` with a
  `max_amount` session budget. `cargo test`: 31 passed. Clippy clean. Not deployed yet.
- `server/`: Express gateway that signs a real ed25519 `chancmmt` commitment for every
  delivered token, verifies it, enforces the budget, streams SSE events, and settles a walk
  away for delivered tokens only. `npm test`: 29 passed.
- `frontend/`: Stellar-native dashboard under `/app/`: channels list, live terminal with
  preset prompts, live meter, protocol trace, receipt, and channel detail with stream rows.
  `npm run build` passes.
- `site/`: landing and sign-in pages rewritten for Stellar and MPP. No Cardano code.

Not done yet (the receipt marks itself SIMULATED until these land):

- No testnet contract ID and no on-chain transaction yet. The demo close is simulated.
- Demo tokens are scripted, not live LLM inference.
- Wallet sign-in buttons on `site/signin.html` are placeholders.
- Sessions and stream rows live in memory and reset on restart.

Full rubric map, proof table, and the 90 second judge path: `docs/DORAHACKS.md`.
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

Environment variables are in `server/.env.example`. Copy to `server/.env` after the testnet
deploy. Never commit secrets.

Checks:

```sh
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
cd server && npm test && npm run typecheck
cd frontend && npm run build
```

## What the terminal shows

1. Pick a prompt and press Run stream.
2. Each token arrives with a new cumulative commitment. The meter shows USDC committed,
   USDC left against the 0.02 USDC budget, and tokens delivered against the 200 token cap.
3. Pick "Long answer: hit the cap" and the gateway stops at 200 tokens and 0.02 USDC.
4. Press Walk away mid-answer and the receipt pays only for tokens that arrived.
5. Open the channel page to see every recorded commitment signature and the channel policy.

## Layout

```
site/        Landing page and sign-in page (static HTML)
frontend/    Dashboard (React, Vite, served under /app)
server/      Gateway (Express, TypeScript, @stellar/mpp peers, Stellar SDK)
contracts/   Soroban channel contract (Rust, soroban-sdk 30)
docs/        Plan, rubric map, Base research, brand
```

## Base prior art

The product structure follows the strongest streaming micropayment build on Base,
`x402-stream`: 402 challenge, live meter, protocol trace, walk away mid-answer, receipt, one
settlement per session, and a simulation mode that says so. Glasswing adapts it to Stellar
MPP channel commitments and drops the tranche: a commitment is signed for every token and
signing is free, so walk away pays for exactly the delivered tokens. The Soroban contract adds
the session budget and one payee. Details: `docs/BASE-RESEARCH.md`.

## Limits

- Testnet only. No real funds.
- The channel contract is unaudited, and so is the upstream one-way channel.
- Per-token pricing is enforced by the gateway before each signature. The contract enforces
  the total budget, one payee, and the owner refund path.
- Demo receipt close is simulated until the testnet deploy.
- Demo tokens come from a scripted source in `server/src/scriptedSource.ts`.

## License

MIT for this repository. `contracts/glasswing-channel` is derived from
`stellar-experimental/one-way-channel` (Apache-2.0) and keeps the notice in
`contracts/glasswing-channel/NOTICE`.
