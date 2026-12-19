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

## Environment variables

Copy `server/.env.example` to `server/.env`. No secret values belong in this file or in git.
The env names are:

- `PORT`, `STELLAR_NETWORK`, `STELLAR_RPC_URL`
- `TOKEN_CODE`, `TOKEN_DECIMALS`, `TOKEN_CONTRACT`, `PRICE_PER_TOKEN_USDC`
- `CHANNEL_CONTRACT`, `MERCHANT_ADDRESS`, `COMMITMENT_PUBLIC_KEY`, `MPP_SECRET_KEY`
- `DEMO_BUDGET_USDC`, `DEMO_TOKEN_INTERVAL_MS`
- `DEMO_COMMITMENT_SECRET`, `DEMO_CHANNEL_ADDRESS` (optional, local demo only)

## Rules for this repository

- No Cardano code, names, or copy in this repository. It is a Stellar build.
- Commit messages are short and technical: `site: ...`, `gateway: ...`, `contract: ...`.
- Do not add AI attribution to commits, docs, or code.
- No em dashes or en dashes. No emoji in source or docs.
- Only work done inside the hackathon window counts. Do not copy files from other repos without
  rewriting them for Stellar.
- Every claim in the README needs a command, a link, or a test next to it.
- Keep the demo honest: scripted tokens are labeled, simulated close is labeled SIMULATED.
- Run before reporting done: `cargo fmt --all -- --check`, `cargo clippy --all-targets -- -D warnings`,
  `cargo test`, `cd server && npm test && npm run typecheck`, `cd frontend && npm run build`.
