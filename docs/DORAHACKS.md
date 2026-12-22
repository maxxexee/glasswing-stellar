# Full Orbit submission notes

## Event

Stellar Hacks: Full Orbit. Submission window December 14 to 29, 2026 (deadline 20:00 UTC).
500 builds, 1,367 hackers, 10 prizes, 10,000 USD in XLM.

Judging: working product 30, innovation 25, market fit 25, code quality 20. Ties go to the
higher working product score. Anything judges cannot confirm counts as not done.

Idea tier: Wild. Full Orbit uses four tiers: Mild, Medium, Spicy, Wild. There is no Hard tier.
Wild is the top tier, above Spicy. Our prompt is the Wild prompt:

> Pay per token. Streaming micropayments for AI inference over MPP payment channels, metered by
> the second or by the token.

Glasswing also includes the base x402 paywall path for one fixed price item. It is the base
part of the product, not the differentiator.

It also fits the Medium prompt "Agent wallet with real limits".

## Rubric map with evidence

| Criterion | Points | What we claim | Where a judge can confirm it | Status |
| --- | --- | --- | --- | --- |
| Working product | 30 | The base x402 paywall sells a fixed price item with one 402 quote, signed proof, delivery, receipt, and `PAYMENT-RESPONSE`. The dashboard Pay once button runs that 402, demo-wallet sign, and signed retry flow. The metered terminal streams an answer per token or per second, signs one Stellar commitment per unit, stops at a budget cap, lets the user walk away mid-answer, shows a receipt, and shows the agent wallet's saved limits. A first-visit interactive walkthrough spotlights each control with a dimmed page and a Skip option. | `npm test` in `server/` has 95 tests covering SSE, per-token and per-second billing, budget caps, walk away, item quotes and delivery, 402 headers, browser item flow, payment proof checks, wallet reservations, rolling window, allowlists, saved-limit refusal, on-chain settlement over HTTP, signed merchant records, chat delivery, and fee-bump envelope building. `npm run dev` in `frontend/` opens the dashboard. | Works locally and on testnet. Streaming close and paywall item purchase settle on chain when configured. |
| Innovation | 25 | Per-token or per-second streaming over MPP channel commitments with an on-chain session budget and an x402 limits layer with spend controls, reservations, and x402 v2 headers. The fixed price paywall is the base x402 path. | `contracts/glasswing-channel` adds `max_amount` to the upstream one-way channel. `server/src/x402/` implements spend controls, reservations, and x402 v2. `docs/X402-LIMITS.md` documents both flows. `docs/BASE-RESEARCH.md` covers protocol references and the Stellar twist. | Contract tested and deployed to testnet at `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED`. Gateway settles stream closes on chain. |
| Market fit | 25 | For AI agent operators and x402 merchants. Fixed price items cover one-shot items, while per-token and per-second metering cover longer work, with saved rolling wallet budget, one payee, and a contract-only owner refund path backed by contract tests. | Dashboard Pay once and stream pages, Agent wallet limits panel, channel policy panel, budget cap preset, and `docs/BASE-RESEARCH.md` source mapping. | Live model uses a free keyless OpenAI-compatible endpoint. The adapter supports keyed providers. No live refund was run. |
| Code quality | 20 | Pure core, thin HTTP shell, typed boundaries, typed error codes, durable ledger seam, limits and protocol docs. | 43 Rust tests, clippy clean, 95 Vitest tests, frontend build, slop check, `llms.txt`, `docs/BASE-RESEARCH.md`, `docs/X402-LIMITS.md`, `docs/FEES.md`. | Verified locally and with testnet settles. See limits below. |

## AI screening checklist (DoraHacks build review)

DoraHacks and several 2026 hackathons screen submissions with an AI reviewer before human
judges. Keep the submission easy to verify:

- README states what works now and what does not. No claim without a command or a link.
- `llms.txt` gives the reviewer a short factual index of the repo.
- Exact run commands, no wallet needed for the demo, no API keys needed.
- Rubric table maps each criterion to a file and a test.
- Limits section names scripted output, per-second demo timing, unaudited contract, custom
  x402 scheme, off-chain rolling budget, and simulated closes without a merchant key. Judges
  cannot confirm what is hidden. Honest limits score better than a failed check.
- No copied Cardano code, no unrelated chains, no inflated metrics.

## 90 second judge path

Live version: open https://glasswing.run/app/#/terminal and https://glasswing.run/app/#/paywall.
No wallet, API key, or funds are needed. For a local run, use these steps. Submission page
copy is in `docs/BUIDL.md`.

1. Start the gateway: `cd server && npm ci && npm start`.
2. Start the dashboard: `cd frontend && npm ci && npm run dev`. Open
   http://127.0.0.1:5173/app/#/paywall
3. Press Pay once on the SVG diagram or the JSON reference. The browser requests
   `GET /api/x402/item`, receives HTTP 402 with `PAYMENT-REQUIRED`, asks the demo agent
   wallet to sign that quote at `POST /api/demo/item-proof`, and retries with
   `PAYMENT-SIGNATURE`. The trace shows 402, SIGN, and PAID. The item appears with a receipt,
   the wallet ledger gains 0.002 USDC, and the channel activity lists an item row. With
   `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` set, the receipt shows On chain and a
   transaction link; without them it shows Simulated close.
4. Open http://127.0.0.1:5173/app/#/terminal. On first visit, the 7-step interactive
   walkthrough dims the page, spotlights each control, and lets the user click the
   highlighted control. Skip tour, Esc, Back, Next, and Done work. "How it works" reopens it.
5. Look at the Agent wallet limits card: 1 USDC saved rolling 24h limit, 0.02 USDC
   per-payment cap, allowed network, allowed payee, spent, pending, remaining.
6. Keep Per token selected. Press Start stream on "Explain MPP in one answer". Watch the
   meter, stream, and protocol trace. A receipt appears with the latest commitment. A local
   run with no `server/.env` shows a SIMULATED CLOSE tag. With `CHANNEL_CONTRACT` and
   `MERCHANT_SECRET_KEY` set, the close settles on chain and the receipt shows the
   transaction hash and a stellar.expert link. The limits card updates spent and remaining.
7. Press New run. Switch to Per second. Pick "Long answer: hit the cap" and press Start
   stream. The stream stops at 5 seconds and 0.02 USDC. The receipt says Budget limit reached.
   Switch back to Per token and the same preset stops at 200 tokens and 0.02 USDC.
8. With Per second selected, pick "Explain MPP in one answer", press Start stream, then
   press "Walk away mid-answer" after one or two seconds. The receipt pays only for delivered
   seconds. The same walk away works in Per token mode.
9. Check the x402 quote and wallet limits from a shell:
   `curl -i 'http://127.0.0.1:4000/api/x402/item?itemId=mpp-flow'` returns 402 at the exact
   item price; `curl http://127.0.0.1:4000/api/x402/items` lists the items.
   `curl -i 'http://127.0.0.1:4000/api/x402/stream?presetId=explain'` returns 402 with a
   `PAYMENT-REQUIRED` header. Add `&billingMode=second` to see per-second terms.
   `curl http://127.0.0.1:4000/api/x402/wallet` shows the saved policy and ledger.
10. Open the channel page to see second, token, and item rows, all prices, and the channel
    policy.
11. Optional: `cargo test` (43 tests) and `cd server && npm test` (95 tests).

## Proof table

Fill each row when the step is done. Empty rows stay empty in the submission until real.

| Proof | Value |
| --- | --- |
| Contract ID on testnet | `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED` (10 USDC deposit, 1 USDC max budget, 25 bps fee, policy caps, recovery role) |
| Contract explorer | https://stellar.expert/explorer/testnet/contract/CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED |
| Open channel transaction | Contract deploy and constructor in one transaction, ledger 6383364: https://stellar.expert/explorer/testnet/tx/2fc6e4b8da70360554fb9bbd568449b288809fc0386e8b2e90b2a2be45f75da9 |
| WASM upload transaction | Ledger 6383318, hash `54f78fc951564e6dc4257e7c9bf9193f8d5c0c0bf863fab4b4a71135c1c318aa`: https://stellar.expert/explorer/testnet/tx/70a21c6a30497ab6c3447a34dac50fd3c115fcb76edaca3744ea159704443768 |
| Settle transaction, session 1 | 81 tokens, 0.0081 USDC paid, cumulative 81000: https://stellar.expert/explorer/testnet/tx/78009df1ae39fc529d7e970fb42514314b0a27c2900f59b06ba25f80643dc29a (ledger 6363099) |
| Settle transaction, session 2 | 79 tokens, 0.0079 USDC paid, cumulative 160000: https://stellar.expert/explorer/testnet/tx/470f2150426ac0b691b5e0adfebed5f009ef499b7d691710ca98c3cc9baa325c (ledger 6363113) |
| Settle transaction, after restart | 81 tokens, 0.0081 USDC paid, cumulative 241000, shows the on-chain withdrawn sync: https://stellar.expert/explorer/testnet/tx/6a07fbec105127fe11e055c6cf4f318421e2021d2c591a0db21f8ab2eb0e8d1a (ledger 6366190) |
| Settle transaction, paywall item | x402 header reference item, 0.002 USDC paid, cumulative 261000: https://stellar.expert/explorer/testnet/tx/878e9614a8a5ba38d5034f6d885805ff2be240ecf277b603c962ecdbae479ac5 (ledger 6366775) |
| Deployment close test | one real close before gateway wiring, on a separate temp channel that is now closed: https://stellar.expert/explorer/testnet/tx/3ed867fcee2ab9e6e9a514f7ab04cfe4d0b91709d2b63f71bd00e3c41fa5768a (ledger 6362644) |
| Gateway tests | 95 passed locally (Vitest), typecheck clean |
| Contract tests | 43 passed locally (cargo test) |
| Clippy | clean (`cargo clippy --all-targets -- -D warnings`) |
| Frontend build | passes (`npm run build`) |
| Live check | passes (`npm run check:live`): health, demo stream, signed x402 item flow (402 quote, demo-wallet proof, signed retry, 0.002 USDC item), x402 quote, signed x402 stream, replay rejection, 3 Horizon confirmations |
| Live signed x402 item flow | Browser Pay once on https://glasswing.run/app/#/paywall: `GET /api/x402/item` 402, `POST /api/demo/item-proof` 200, signed `GET /api/x402/item` 200, 0.002 USDC on chain: https://stellar.expert/explorer/testnet/tx/85736ae945ed596dc55083c1b953f98729e596faecf932365b3b7f7df0a16c37 |
| Live walk-away settle | 30 tokens, 0.003 USDC paid against 0.02 budget: https://stellar.expert/explorer/testnet/tx/1ce244fda4b2f8bab6e3524999cd2bbc94c43d1b9de2469f4fc3adf7ffe847a8 |
| Live heartbeat stream | 81 tokens, 0.0081 USDC paid: https://stellar.expert/explorer/testnet/tx/a349f55245ddda2c58e1ce1ab588ff2a214a970c3ccd948ebc3919c427f3b328 |
| Live model stream | 48 tokens, 0.0048 USDC paid: https://stellar.expert/explorer/testnet/tx/4c36e16e7c03a40bda1655cb5c5c2db59af2d2dc40b90e553fe97b2a40b1876c |
| Standalone preview | rebuilt (`site/dashboard.html`, 431 KB; self-hosted fonts, mock data labelled Preview mode, Pay once page, Merchant chat page, per-token and per-second modes, interactive 7-step walkthrough) |
| Policy and fee contract tests | `cargo test`: per-payment cap, fixed-period cap and bucket reset, merchant cap, session expiry, session rotate and revoke, recovery delay and cancel, fee accrual, sweep, waiver on close and refund |
| Merchant records and chat | `server/src/merchant.test.ts`: signed record verification, invalid proof refusal, verified demo merchant list, chat delivery through the real 402 quote, wallet proof, and signed retry flow |
| Public demo URL | https://glasswing.run/app/ and https://glasswing.run/app/#/terminal live; API health https://glasswing-stellar-api.brimble.app/api/health |
| BUIDL page copy | `docs/BUIDL.md` |
| Demo video | not recorded yet |

## Is this new for Stellar?

It is a real twist on known ideas, not a new payment primitive. Sources are in
`docs/BASE-RESEARCH.md`.

- Known before Glasswing: Superfluid per-second streams, zerohash Streaming Acceptance
  session pricing and caps, x402-stream on Base, CDP `batch-settlement` on EVM, and MPP
  channel commitments on Stellar.
- Official Stellar x402 in the sources checked: `@x402/stellar` supports the `exact` scheme
  only. MPP channel mode does not include a per-token or per-second inference meter, session
  budget, or x402 spend controls.
- Glasswing twist: per-token or per-second meter over MPP channel commitments on Stellar,
  an on-chain `max_amount` session budget, x402 v2 spend controls with wallet reservation,
  and one close.
- We found no existing Stellar project that combines these exact pieces in the sources we
  checked. We do not claim to be the first streaming payment or the first per-token billing
  product.

## Known limits (keep these in the BUIDL page)

- Testnet only. No real funds. Paywall items are pre-made demo content.
- The channel contract is unaudited.
- The live model uses a free keyless OpenAI-compatible endpoint. The adapter works with any
  keyed OpenAI-compatible provider through `MODEL_BASE_URL`, `MODEL_API_KEY`, and
  `MODEL_NAME`. Second mode releases 25 words on a 1 second timer tick; with the model
  adapter, text arrives as one completion before the stream starts.
- The x402 scheme `glasswing-channel` is custom to Glasswing. A standard x402 Stellar client
  needs custom scheme registration for it.
- Settled sessions, receipts, rows, and the channel total persist with `DEMO_STATE_PATH`.
  Active streams live in memory and end on restart. The wallet ledger persists with
  `X402_SPEND_STORE_PATH` on the live deployment. On the first session after a restart the
  gateway reads the channel's on-chain withdrawn total.
- Wallet sign-in uses real ed25519 signatures and gateway sessions. The signature and
  session API is verified with generated keys. Browser wallet extension UI flows are
  untested with a real extension.
- Per-token or per-second price is enforced by the gateway before each signature. The live
  channel contract enforces the total session budget, one payee, one token, per-payment cap,
  fixed-period cap, merchant cap, session key expiry and revoke, recovery role, and operator
  fee accrual and sweep. Contract tests cover `close_start` and `refund`. The gateway signs
  payee settlements only; it has no owner refund signing key or refund action, and no live
  refund has been run.
- Rolling 24 hour wallet limits live off chain in the gateway. The live contract adds fixed
  period caps and exact period state on chain.
- The fee model is documented in `docs/FEES.md`. The live channel charges 25 bps to the owner
  address, accrues in contract storage, and sweeps at 1 USDC. Below 1 USDC accrued fees are
  waived on close or refund.
- Signed merchant records keep custom entries in memory and reset on restart. The demo
  merchant record is seeded from the configured merchant key. The fee relay accepts one
  Soroban contract call, has no auth or rate limit, and is disabled without
  `FEE_BUMP_SECRET_KEY`.
- Paywall success sets `PAYMENT-RESPONSE` with the receipt's `settlementMode`, transaction
  hash when on chain, and the full receipt for the dashboard. The x402 paid stream sends its
  close settlement in the final SSE receipt and in a `PAYMENT-RESPONSE` HTTP trailer on a
  normal close.
- Streaming close and paywall item purchase settle on chain on testnet when
  `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set. Without those variables both closes
  are marked `SIMULATED CLOSE`.
- The demo agent wallet is configured and held by the server operator.
