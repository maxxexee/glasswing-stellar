# Agent notes

## One command to start the demo

```sh
cd server && npm ci && npm start
```

The gateway listens on http://127.0.0.1:4000. The dashboard is a separate Vite app:

```sh
cd frontend && npm ci && npm run dev
```

Terminal: http://127.0.0.1:5173/app/#/terminal

x402 endpoints: `GET /api/x402/items` lists fixed price items; `GET /api/x402/item?itemId=mpp-flow`
and `GET /api/x402/stream?presetId=explain` return 402 with `PAYMENT-REQUIRED`;
`POST /api/demo/item-proof` signs an active item quote with the demo agent wallet;
`GET /api/x402/wallet` is the read-only limits view.
Merchant records: `GET /api/merchants` and signed `POST /api/merchants`; chat delivery:
`POST /api/chat`. Optional fee relay: `POST /api/relay/fee-bump`.
Limits, x402 structure, and fee model: `server/src/x402/`, `docs/X402-LIMITS.md`,
`docs/FEES.md`, `docs/BASE-RESEARCH.md`.

## Environment variables

Copy `server/.env.example` to `server/.env`. No secret values belong in this file or in git.
The env names are:

- `PORT`, `STELLAR_NETWORK`, `STELLAR_RPC_URL`
- `TOKEN_CODE`, `TOKEN_DECIMALS`, `TOKEN_CONTRACT`, `PRICE_PER_TOKEN_USDC`,
  `PRICE_PER_SECOND_USDC`, `PRICE_PER_ITEM_USDC`
- `CHANNEL_CONTRACT`, `MERCHANT_ADDRESS`, `OWNER_ADDRESS`, `COMMITMENT_PUBLIC_KEY`,
  `MPP_SECRET_KEY`, `MERCHANT_SECRET_KEY` (merchant key pays fees and authorizes on-chain
  settle; without it, or without `CHANNEL_CONTRACT`, close stays simulated)
- `DEMO_BUDGET_USDC`, `DEMO_TOKEN_INTERVAL_MS`, `DEMO_SECOND_INTERVAL_MS`,
  `DEMO_TOKENS_PER_SECOND`, `DEMO_HEARTBEAT_TIMEOUT_MS`
- `DEMO_COMMITMENT_SECRET`, `DEMO_CHANNEL_ADDRESS` (optional, local demo only)
- `DEMO_STATE_PATH` (optional JSON state for settled views, receipts, rows, and channel total)
- `MODEL_BASE_URL`, `MODEL_API_KEY`, `MODEL_NAME`, `MODEL_TIMEOUT_MS` (optional
  OpenAI-compatible model adapter)
- `X402_MAX_PER_PAYMENT_USDC` (optional, defaults to `DEMO_BUDGET_USDC`)
- `X402_MAX_CUMULATIVE_USDC` (default `1`), `X402_MAX_CUMULATIVE_WINDOW` (default `24h`)
- `X402_SPEND_STORE_PATH` (optional JSON ledger, one writer process)
- `OPERATOR_FEE_BPS` (default `25`), `OPERATOR_FEE_ADDRESS`, `FEE_SWEEP_MIN_USDC`
  (default `1`), `FEE_BUMP_SECRET_KEY` (optional fee relay sponsor)

## Rules for this repository

- No Cardano code, names, or copy in this repository. It is a Stellar build.
- Commit messages are short and technical: `site: ...`, `gateway: ...`, `contract: ...`.
- Do not add AI attribution to commits, docs, or code.
- No em dashes or en dashes. No emoji in source or docs.
- Only work done inside the hackathon window counts. Do not copy files from other repos without
  rewriting them for Stellar.
- Every claim in the README needs a command, a link, or a test next to it.
- Keep the demo honest: scripted tokens are labeled, a simulated close is labeled SIMULATED,
  and an on-chain close shows the transaction hash.
- Run before reporting done: `cargo fmt --all -- --check`, `cargo clippy --all-targets -- -D warnings`,
  `cargo test`, `cd server && npm test && npm run typecheck`, `cd frontend && npm run build`.
