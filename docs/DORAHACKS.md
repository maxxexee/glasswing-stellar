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
| Working product | 30 | The base x402 paywall sells a fixed price item with one 402 quote, signed proof, delivery, receipt, and `PAYMENT-RESPONSE`. The metered terminal streams an answer per token or per second, signs one Stellar commitment per unit, stops at a budget cap, lets the user walk away mid-answer, shows a receipt, and shows the agent wallet's saved limits. A first-visit interactive walkthrough spotlights each control with a dimmed page and a Skip option. | `npm test` in `server/` has 83 tests covering SSE, per-token and per-second billing, budget caps, walk away, item quotes and delivery, 402 headers, payment proof checks, wallet reservations, rolling window, allowlists, saved-limit refusal, and on-chain settlement over HTTP. `npm run dev` in `frontend/` opens the dashboard. | Works locally and on testnet. Streaming close and paywall item purchase settle on chain when configured. |
| Innovation | 25 | Per-token or per-second streaming over MPP channel commitments with an on-chain session budget and an x402 limits layer based on official Coinbase CDP and Base structures. The fixed price paywall is the base x402 path, not claimed as new. | `contracts/glasswing-channel` adds `max_amount` to the upstream one-way channel. `server/src/x402/` implements spend controls, reservations, and x402 v2. `docs/X402-LIMITS.md` documents both flows. `docs/BASE-RESEARCH.md` covers prior art and the Stellar twist. | Contract tested and deployed to testnet at `CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT`. Gateway settles stream closes on chain. |
| Market fit | 25 | For AI agent operators and x402 merchants. Fixed price items cover one-shot items, while per-token and per-second metering cover longer work, with saved rolling wallet budget, one payee, and owner reclaim of unspent budget. | Dashboard Pay once and stream pages, Agent wallet limits panel, channel policy panel, budget cap preset, and `docs/BASE-RESEARCH.md` source mapping. | Needs a real provider adapter after the hackathon. |
| Code quality | 20 | Pure core, thin HTTP shell, typed boundaries, official error codes, durable ledger seam, honest limits. | 31 Rust tests, clippy clean, 83 Vitest tests, frontend build, slop check, `llms.txt`, `docs/BASE-RESEARCH.md`, `docs/X402-LIMITS.md`. | Verified locally and with testnet settles. See limits below. |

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
No wallet, API key, or funds are needed. For a local run, use these steps:

1. Start the gateway: `cd server && npm ci && npm start`.
2. Start the dashboard: `cd frontend && npm ci && npm run dev`. Open
   http://127.0.0.1:5173/app/#/paywall
3. Press Pay once on the SVG diagram or the JSON reference. The trace shows 402, SIGN, and
   PAID. The item appears with a receipt, the wallet ledger gains 0.002 USDC, and the channel
   activity lists an item row. With `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` set, the
   receipt shows On chain and a transaction link; without them it shows Simulated close.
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
11. Optional: `cargo test` (31 tests) and `cd server && npm test` (83 tests).

## Proof table

Fill each row when the step is done. Empty rows stay empty in the submission until real.

| Proof | Value |
| --- | --- |
| Contract ID on testnet | `CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT` (10 USDC deposit, 1 USDC max budget) |
| Contract explorer | https://stellar.expert/explorer/testnet/contract/CAUFOE67CU77YNTZPJ2J364RRGBGFCJYNNWQB7LVME64HQ2NTO3XC7CT |
| Open channel transaction | not recorded in this table yet. The channel shows as open on testnet with the deposit and budget above |
| Settle transaction, session 1 | 81 tokens, 0.0081 USDC paid, cumulative 81000: https://stellar.expert/explorer/testnet/tx/78009df1ae39fc529d7e970fb42514314b0a27c2900f59b06ba25f80643dc29a (ledger 6363099) |
| Settle transaction, session 2 | 79 tokens, 0.0079 USDC paid, cumulative 160000: https://stellar.expert/explorer/testnet/tx/470f2150426ac0b691b5e0adfebed5f009ef499b7d691710ca98c3cc9baa325c (ledger 6363113) |
| Settle transaction, after restart | 81 tokens, 0.0081 USDC paid, cumulative 241000, shows the on-chain withdrawn sync: https://stellar.expert/explorer/testnet/tx/6a07fbec105127fe11e055c6cf4f318421e2021d2c591a0db21f8ab2eb0e8d1a (ledger 6366190) |
| Settle transaction, paywall item | x402 header reference item, 0.002 USDC paid, cumulative 261000: https://stellar.expert/explorer/testnet/tx/878e9614a8a5ba38d5034f6d885805ff2be240ecf277b603c962ecdbae479ac5 (ledger 6366775) |
| Deployment close test | one real close before gateway wiring, on a separate temp channel that is now closed: https://stellar.expert/explorer/testnet/tx/3ed867fcee2ab9e6e9a514f7ab04cfe4d0b91709d2b63f71bd00e3c41fa5768a (ledger 6362644) |
| Gateway tests | 83 passed locally (Vitest), typecheck clean |
| Contract tests | 31 passed locally (cargo test) |
| Clippy | clean (`cargo clippy --all-targets -- -D warnings`) |
| Frontend build | passes (`npm run build`) |
| Live check | passes (`npm run check:live`): health, demo stream, demo item, x402 quote, signed x402 stream, replay rejection, 3 Horizon confirmations |
| Live walk-away settle | 30 tokens, 0.003 USDC paid against 0.02 budget: https://stellar.expert/explorer/testnet/tx/1ce244fda4b2f8bab6e3524999cd2bbc94c43d1b9de2469f4fc3adf7ffe847a8 |
| Live heartbeat stream | 81 tokens, 0.0081 USDC paid: https://stellar.expert/explorer/testnet/tx/a349f55245ddda2c58e1ce1ab588ff2a214a970c3ccd948ebc3919c427f3b328 |
| Live model stream | 48 tokens, 0.0048 USDC paid: https://stellar.expert/explorer/testnet/tx/4c36e16e7c03a40bda1655cb5c5c2db59af2d2dc40b90e553fe97b2a40b1876c |
| Standalone preview | rebuilt (`site/dashboard.html`, 420 KB; self-hosted fonts, mock data labelled Preview mode, Pay once page, per-token and per-second modes, interactive 7-step walkthrough) |
| Public demo URL | https://glasswing.run/app/ and https://glasswing.run/app/#/terminal live; API health https://glasswing-stellar-api.brimble.app/api/health |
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

- The channel contract is unaudited and derived from an unaudited upstream contract.
- The streaming close and the paywall item purchase settle on chain on testnet when the
  gateway has `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY`. A local run without `.env` shows
  SIMULATED CLOSE.
- Demo output comes from the model adapter on the live deployment and from scripted presets
  otherwise. Second mode releases 25 words per 1 second timer tick; model text arrives in one
  completion before the stream starts. The live model points at a free keyless endpoint.
- Settled sessions, receipts, rows, and the channel total persist with `DEMO_STATE_PATH`.
  Active streams are not persisted and reset on restart. The wallet ledger persists with
  `X402_SPEND_STORE_PATH` on the live deployment.
- `site/signin.html` connects Varial, xBull, Albedo, or LOBSTR, signs the gateway nonce, and
  stores the gateway session and address-bound policy locally. The wallet extension UI flows
  were not exercised with a real extension; the gateway flow was tested with generated keys.
- Per-token or per-second price is enforced by the gateway before each signature. The
  contract enforces the total session budget, one payee, and the owner refund path.
- x402 scheme `glasswing-channel` is custom to Glasswing. It follows the official
  `batch-settlement` model but is not the official EVM contract and not `@x402/stellar`
  `exact`.
- The rolling 24 hour wallet limit is enforced off chain by the gateway. On-chain period
  spend permissions are future work.
- Paywall success sets `PAYMENT-RESPONSE` with the receipt's `settlementMode` and the
  transaction hash when on chain. The stream close is reported in the final SSE receipt with
  `mode: "onchain"` and the transaction hash when configured. The paid stream also sends the
  close settlement as a `PAYMENT-RESPONSE` HTTP trailer on a normal close; Node `fetch` does
  not expose trailers.
- The demo agent wallet is configured and held by the server operator.
