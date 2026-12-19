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

Glasswing is a Stellar channel where an agent streams USDC per token to one inference
provider, inside a session budget enforced by a Soroban contract.

## What the demo does today

1. The terminal asks the gateway for a stream: `GET /api/demo/stream?presetId=...`.
2. The gateway sends a `challenge` event: 402 terms, price per token, budget, token cap, and
   an initial zero commitment signed by the agent key.
3. For each token, the gateway signs a new cumulative `chancmmt` commitment, verifies it,
   records it, and sends the token plus updated meter values.
4. If the next token would pass the budget, the engine stops and closes the session.
5. If the user presses Walk away, the client aborts the stream. `POST /api/sessions/:id/settle`
   closes with the latest commitment for delivered tokens only.
6. The receipt shows tokens delivered, USDC paid, USDC left, the latest signature, and a
   SIMULATED CLOSE tag until the contract is deployed.

## Architecture

```
site/                 landing and sign-in pages (static)
frontend/             React dashboard under /app
  src/api/            typed client and SSE reader
  src/pages/          ChannelsPage, ChannelPage, TerminalPage, useTerminal
  src/ui/             MeterPanel, TracePanel, ReceiptPanel, PresetPicker, ModeBanner
server/               Express gateway
  src/commitment.ts    chancmmt XDR encode/decode and ed25519 sign/verify
  src/meteredSession.ts pure session state machine, one commitment per token
  src/demoService.ts   in-memory gateway, session and row storage, simulated close
  src/demoStream.ts    SSE writer with abort handling
  src/scriptedSource.ts scripted prompt presets (replace with a model adapter)
  src/routes.ts        health and channel routes
contracts/
  glasswing-channel/   Soroban channel with session budget (fork)
docs/                 rubric map, Base research, plan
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

## Base structure we adopted

See `docs/BASE-RESEARCH.md`. From x402-stream: 402 challenge, live meter, protocol trace,
walk away mid-answer, receipt, simulation mode, pure core with thin HTTP shell. From Base
Micropayments: off-chain payments netted into one on-chain settlement. From Superfluid and
zerohash: per-unit pricing with a session cap and a settlement unit.

Stellar improvement: no tranche. Every token gets its own off-chain commitment, so walking
away pays for exactly the delivered tokens. On Base, EIP-3009 authorizations require tranches
that bound exposure to one tranche.

## Rubric map

See `docs/DORAHACKS.md` for the full table, judge path, and proof rows.

| Criterion | Points | Proof |
| --- | --- | --- |
| Working product | 30 | Local terminal, 29 server tests, 31 contract tests. Testnet deploy still missing. |
| Innovation | 25 | Per-token MPP commitments plus on-chain session budget. No tranche. |
| Market fit | 25 | AI agent operators paying inference providers with hard cost caps. |
| Code quality | 20 | Pure core, typed boundaries, clippy clean, slop check, honest limits, llms.txt. |

## Milestones

- [x] Repo, site copy for Stellar, dashboard, gateway skeleton.
- [x] Channel contract fork with `max_amount` policy, 31 tests, clippy clean.
- [x] Commitment encoder, session engine, SSE demo, walk away, budget cap, 29 tests.
- [x] Stellar-native dashboard: channels, live terminal, meter, trace, receipt.
- [ ] Testnet deploy: USDC SAC, channel contract, real close transaction.
- [ ] Wire gateway to chain for real `close` and explorer links.
- [ ] Replace scripted source with an optional real model adapter.
- [ ] Public URL, demo video, BUIDL page, filled proof table.

## Deploy next

1. Install Stellar CLI 30.x.
2. Build wasm: `stellar contract build --manifest-path contracts/glasswing-channel/Cargo.toml`.
3. Fund a testnet deployer with friendbot.
4. Deploy channel with testnet USDC SAC and `max_amount = 200000` (0.02 USDC), depositing at
   least 0.02 USDC.
5. Set `CHANNEL_CONTRACT`, `MERCHANT_ADDRESS`, `COMMITMENT_PUBLIC_KEY` in `server/.env`.
6. Add a `closeWithLatestCommitment` path to the gateway, record the transaction hash, and
   switch the receipt to `mode: "onchain"`.

## Known limits

- Contract is unaudited.
- Close is simulated in the demo.
- Tokens are scripted, not live inference.
- Storage is in memory.
- Wallet sign-in is not wired.
