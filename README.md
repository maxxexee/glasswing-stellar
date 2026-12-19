# Glasswing

Streaming payments for AI agents, capped on Stellar.

Glasswing opens a Stellar payment channel with one allowlisted inference provider and a session
budget fixed in a Soroban contract. An AI agent pays per token over MPP (Machine Payments
Protocol) by signing cumulative commitments off chain. The contract caps the total and settles
in USDC when the stream closes.

Built for Stellar Hacks: Full Orbit (December 14 to 29, 2026).

## Status

Scaffold. This repository is being built inside the hackathon window. Nothing in this section is
a finished claim.

Working now:
- Landing page and sign-in page, rewritten for Stellar (no Cardano code).
- Gateway with `GET /api/health`, `GET /api/vaults`, `GET /api/vaults/:address`,
  `GET /api/vaults/:address/streams`.
- USDC fixed point metering helpers with 7 tests.
- Dashboard shell for the vault list and the stream view.

Next, in order:
1. Soroban channel contract with a session budget and one payee, tested with `cargo test`.
2. Testnet deploy with the USDC Stellar Asset Contract.
3. MPP session gateway that meters inference per token and verifies commitments.
4. Demo agent and live stream view with real transaction proof.
5. Judge kit: run steps, proof table, limits, and a 3-minute demo video.

## How to run

Needs Node 22 or newer. Paths are from the repository root.

```sh
cd server && npm ci && npm start
# Gateway on http://127.0.0.1:4000
```

```sh
cd frontend && npm ci && npm run dev
# Dashboard on http://127.0.0.1:5173/app/
```

Open the static pages directly, or serve them:

```sh
npx --yes serve site -l 8080
# http://127.0.0.1:8080/index.html
# http://127.0.0.1:8080/signin.html
```

Environment variables are listed in `server/.env.example`. Copy it to `server/.env` and fill the
values after the testnet deploy. Never commit secrets.

Checks:

```sh
cd server && npm test && npm run typecheck
cd frontend && npm run build
```

## Layout

```
site/        Landing page and sign-in page (static HTML)
frontend/    Dashboard (React, Vite, served under /app)
server/      Gateway (Express, TypeScript, @stellar/mpp)
contracts/   Soroban channel contract (next step)
docs/        Plan, rubric map, deploy notes
```

## Limits

- Testnet only for now. No real funds.
- The channel contract is not deployed yet.
- The upstream one-way-channel contract is unaudited, and so is any fork in this repository.
- Per-token pricing is checked by the gateway. The contract enforces the total budget, the payee,
  and the owner refund path.

## License

MIT for this repository. The channel contract will be derived from
`stellar-experimental/one-way-channel` (Apache-2.0) and will keep that notice.
