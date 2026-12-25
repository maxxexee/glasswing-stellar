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
| Working product | 30 | The base x402 paywall sells a fixed price item with one 402 quote, signed proof, delivery, receipt, and `PAYMENT-RESPONSE`. The dashboard Pay once button runs that 402, demo-wallet sign, and signed retry flow. The metered terminal accepts a custom live prompt and a real model streams the answer token by token, or runs a reproducible preset. It signs one Stellar commitment per unit, stops at a budget cap, lets the user walk away mid-answer, shows a receipt, and shows the agent wallet's saved limits. The proof strip shows the live contract, latest settlement transaction, and a copyable agent 402 command. A first-visit interactive walkthrough spotlights each control with a dimmed page and a Skip option. | `npm test` in `server/` has 109 tests covering native model SSE streaming, custom prompt validation, SSE, per-token and per-second billing, budget caps, walk away, item quotes and delivery, 402 headers, browser item flow, payment proof checks, wallet reservations, rolling window, allowlists, saved-limit refusal, on-chain settlement over HTTP, signed merchant records, chat delivery, and fee-bump envelope building. `npm run dev` in `frontend/` opens the dashboard. | Works locally and on testnet. Live prompts and preset streams use the live model, and streaming close and paywall item purchase settle on chain when configured. |
| Innovation | 25 | Per-token or per-second streaming over MPP channel commitments with an on-chain session budget and an x402 limits layer with spend controls, reservations, and x402 v2 headers. The fixed price paywall is the base x402 path. | `contracts/glasswing-channel` adds `max_amount` to the upstream one-way channel. `server/src/x402/` implements spend controls, reservations, and x402 v2. `docs/X402-LIMITS.md` documents both flows. `docs/BASE-RESEARCH.md` covers protocol references and the Stellar twist. | Contract tested and deployed to testnet at `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED`. Gateway settles stream closes on chain. |
| Market fit | 25 | For AI agent operators and x402 merchants. Fixed price items cover one-shot items, while per-token and per-second metering cover longer work, with saved rolling wallet budget, one payee, and a contract-only owner refund path backed by contract tests. | Dashboard Pay once and stream pages, Agent wallet limits panel, channel policy panel, budget cap preset, and `docs/BASE-RESEARCH.md` source mapping. | Live model uses a free keyless OpenAI-compatible endpoint. The adapter supports keyed providers. No live refund was run. |
| Code quality | 20 | Pure core, thin HTTP shell, typed boundaries, typed error codes, durable ledger seam, limits and protocol docs. | 43 Rust tests, clippy clean, 109 Vitest tests, frontend build, slop check, `llms.txt`, `docs/BASE-RESEARCH.md`, `docs/X402-LIMITS.md`, `docs/FEES.md`. | Verified locally and with testnet settles. See limits below. |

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
4. Open http://127.0.0.1:5173/app/#/terminal. On first visit, the 8-step interactive
   walkthrough dims the page, spotlights each control, and lets the user click the
   highlighted control. Skip tour, Esc, Back, Next, and Done work. "How it works" reopens it.
5. Look at the Agent wallet limits card: 1 USDC saved rolling 24h limit, 0.02 USDC
   per-payment cap, allowed network, allowed payee, spent, pending, remaining.
6. On the deployed gateway, type your own question in "Ask the live model anything" and
   press Ask live model. The model streams its own answer over SSE, one signed proof is
   added per real token, and the receipt settles on chain with a transaction link. The proof strip
   shows the contract, the latest settlement, and a copyable agent quote command. On a
   local run without `MODEL_BASE_URL` and `MODEL_API_KEY` the prompt box is hidden and only
   scripted presets run.
7. Press New run. Leave the prompt empty, keep Per token selected, and press Start stream on
   "Explain MPP in one answer". Watch the meter, stream, and protocol trace. A local run
   with no `server/.env` shows a SIMULATED CLOSE tag. With `CHANNEL_CONTRACT` and
   `MERCHANT_SECRET_KEY` set, the close settles on chain and the receipt shows the
   transaction hash and a stellar.expert link. The limits card updates spent and remaining.
8. Press New run. Switch to Per second. Pick "Long answer: hit the cap" and press Start
   stream. The stream stops at 5 seconds and 0.02 USDC. The receipt says Budget limit reached.
   Switch back to Per token and the same preset stops at 200 tokens and 0.02 USDC.
9. With Per second selected, pick "Explain MPP in one answer", press Start stream, then
   press "Walk away mid-answer" after one or two seconds. The receipt pays only for delivered
   seconds. The same walk away works in Per token mode.
10. Check the x402 quote and wallet limits from a shell:
    `curl -i 'http://127.0.0.1:4000/api/x402/item?itemId=mpp-flow'` returns 402 at the exact
    item price; `curl http://127.0.0.1:4000/api/x402/items` lists the items.
    `curl -i 'http://127.0.0.1:4000/api/x402/stream?presetId=explain'` returns 402 with a
    `PAYMENT-REQUIRED` header. Add `&billingMode=second` to see per-second terms. Add
    `presetId=custom&prompt=...` to bind a custom live prompt into the quote. A quote for
    `presetId=custom` without a model adapter returns 503 `model_unavailable`.
    `curl http://127.0.0.1:4000/api/x402/wallet` shows the saved policy and ledger.
11. Open the channel page to see second, token, and item rows, all prices, and the channel
    policy.
12. Optional: `cargo test` (43 tests) and `cd server && npm test` (109 tests).

## Proof table

Fill each row when the step is done. Empty rows stay empty in the submission until real.

| Proof | Value |
| --- | --- |
| Contract ID on testnet | `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED` (10 USDC deposit, 1 USDC max budget, 25 bps fee, policy caps, recovery role) |
| Contract explorer | https://stellar.expert/explorer/testnet/contract/CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED |
| Open channel transaction | Contract deploy and constructor in one transaction, ledger 6383364: https://stellar.expert/explorer/testnet/tx/2fc6e4b8da70360554fb9bbd568449b288809fc0386e8b2e90b2a2be45f75da9 |
| WASM upload transaction | Ledger 6383318, hash `54f78fc951564e6dc4257e7c9bf9193f8d5c0c0bf863fab4b4a71135c1c318aa`: https://stellar.expert/explorer/testnet/tx/70a21c6a30497ab6c3447a34dac50fd3c115fcb76edaca3744ea159704443768 |
| Settle transaction, demo stream | 50 tokens, 0.005 USDC paid on the new channel: https://stellar.expert/explorer/testnet/tx/66822bade237686071276b0b9536badc8b947af6c4cfd5b1bcc5fedc4acdfc8b (ledger 6399049) |
| Settle transaction, x402 item | 0.002 USDC paid for `mpp-flow`: https://stellar.expert/explorer/testnet/tx/f5b6eb449f2ff9862e8f45b3cd3e83a420b1999939184b530e2275a5ad5baa23 (ledger 6399050) |
| Settle transaction, signed x402 stream | 75 tokens, 0.0075 USDC paid: https://stellar.expert/explorer/testnet/tx/3d25284040a6c3c5100c07eb3b02874cc52cce97d519653135a2b56c999a802c (ledger 6399053) |
| Settle transaction, custom live prompt stream | 30 tokens, 0.003 USDC paid for prompt "Explain Stellar payment channels in one short sentence.": https://stellar.expert/explorer/testnet/tx/b99be4c733d59ea8584757fa1228f27f96c31c9032a9cd520aed76b646e59d1f (ledger 6399785) |
| Settle transaction, demo video custom live prompt | 36 tokens, 0.0036 USDC paid for prompt "Explain Stellar payment channels in one sentence.": https://stellar.expert/explorer/testnet/tx/533d7d4c3c1f274688aabbaf607287b273de106ebc170e604de779c560184229 (ledger 6400957) |
| Settle transaction, demo video walk away | 3 seconds, 0.012 USDC paid after walk away mid-answer: https://stellar.expert/explorer/testnet/tx/f5516a99d18949dbc504e164af530ee684a435f1f9893a93224b6018936a7f1b (ledger 6400962) |
| Settle transaction, demo video budget cap | 200 tokens, 0.02 USDC paid at the budget cap: https://stellar.expert/explorer/testnet/tx/e66f4b84c2d948e227d8713bf632afed01b068d38a4895892ea2ab690cc1e1c7 (ledger 6400969) |
| Settle transaction, demo video x402 item | 0.002 USDC paid for `mpp-flow` on the Pay once page: https://stellar.expert/explorer/testnet/tx/a142b97e304e27e1f44ed77eab5f0d08897d1da19901e5968651ee9199a8aa27 (ledger 6400972) |
| Fee accrual state | `withdrawn` 3632000 and `merchant_paid` 3632000 base units, `accrued_fee` 9079 base units, `period_spent` 3632000, channel `balance` 96368000; read with `stellar contract invoke` on the new channel |
| Gateway tests | 109 passed locally (Vitest, 16 files), typecheck clean |
| Contract tests | 43 passed locally (cargo test) |
| Clippy | clean (`cargo clippy --all-targets -- -D warnings`) |
| Frontend build | passes (`npm run build`) |
| Live check | passes (`npm run check:live`, 2026-12-23): health, live model and custom prompt flags, demo stream, custom live prompt stream, signed x402 item flow (402 quote, demo-wallet proof, signed retry, 0.002 USDC item), x402 quote, signed x402 stream, replay rejection, 4 Horizon confirmations |
| Policy and fee contract tests | `cargo test`: per-payment cap, fixed-period cap and bucket reset, merchant cap, session expiry, session rotate and revoke, recovery delay and cancel, fee accrual, sweep, waiver on close and refund |
| Merchant records and chat | `server/src/merchant.test.ts`: signed record verification, invalid proof refusal, verified demo merchant list, chat delivery through the real 402 quote, wallet proof, and signed retry flow |
| Public demo URL | https://glasswing.run/app/ and https://glasswing.run/app/#/terminal live; API health https://glasswing-stellar-api.brimble.app/api/health |
| BUIDL page copy | `docs/BUIDL.md` |
| Demo video | recorded 2026-12-23 from the live testnet app: https://youtu.be/R2AKFfhdOoA (2:30, 1080p, captions on YouTube, ElevenLabs voiceover) |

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
- The channel contract is unaudited. The deployed testnet channel was built before the
  recovery role clear on claim; the fix is in source for the next deployment.
- The live model uses a free keyless OpenAI-compatible endpoint. The adapter works with any
  keyed OpenAI-compatible provider through `MODEL_BASE_URL`, `MODEL_API_KEY`, and
  `MODEL_NAME`. The adapter requests streaming completions over SSE, with a JSON fallback.
  Token mode splits model output with the GPT o200k_base tokenizer and signs one commitment
  per real token. Second mode with the live model bills one unit per started wall-clock
  second that delivers output; scripted presets deliver 25 tokens per second. A model from
  another family can use a different tokenizer, so its own token count can differ slightly
  from the count billed here.
- The x402 scheme `glasswing-channel` is custom to Glasswing. A standard x402 Stellar client
  needs custom scheme registration for it.
- Active stream sessions live in gateway memory and spend entries live in one JSON file.
  Brimble runs one instance because the service mounts a persistent disk at `/data`.
  Self-hosted replicas need a shared session and ledger store.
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
