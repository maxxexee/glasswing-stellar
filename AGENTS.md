# Agent notes

## One command to start the demo

```sh
cd server && npm ci && npm start
```

The gateway listens on http://127.0.0.1:4000. The dashboard is a separate Vite app:

```sh
cd frontend && npm ci && npm run dev
```

## Environment variables

Copy `server/.env.example` to `server/.env`. No secret values belong in this file or in git.
The release env names are:

- `PORT`, `STELLAR_NETWORK`, `STELLAR_RPC_URL`
- `TOKEN_CODE`, `TOKEN_DECIMALS`, `TOKEN_CONTRACT`, `PRICE_PER_TOKEN_USDC`
- `CHANNEL_CONTRACT`, `MERCHANT_ADDRESS`, `COMMITMENT_PUBLIC_KEY`, `MPP_SECRET_KEY`
- `COMMITMENT_SECRET` (local demo only)

## Rules for this repository

- No Cardano code, names, or copy in this repository. It is a Stellar build.
- Commit messages are short and technical: `site: ...`, `gateway: ...`, `contract: ...`.
- Do not add AI attribution to commits, docs, or code.
- No em dashes or en dashes. No emoji in source or docs.
- Only work done inside the hackathon window counts. Do not copy files from other repos without
  rewriting them for Stellar.
- Every claim in the README needs a command, a link, or a test next to it.
- Run `npm test`, `npm run typecheck`, `npm run build`, and `cargo test` before reporting done.
