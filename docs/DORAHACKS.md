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

It also fits the Medium prompt "Agent wallet with real limits".

## Rubric map with evidence

| Criterion | Points | What we claim | Where a judge can confirm it | Status |
| --- | --- | --- | --- | --- |
| Working product | 30 | A metered terminal streams an answer token by token, signs one Stellar commitment per token, stops at a budget cap, lets the user walk away mid-answer, and shows a receipt | `npm test` in `server/` covers the SSE flow, budget cap, and walk away over HTTP. `npm run dev` in `frontend/` opens the terminal. | Works locally. On-chain close is simulated and not yet deployed. |
| Innovation | 25 | Per-token streaming over MPP channel commitments with an on-chain session budget. Unlike x402-stream on Base, there is no tranche, so walk away pays exactly the tokens delivered | `contracts/glasswing-channel` adds `max_amount` to the upstream one-way channel. `server/src/commitment.ts` builds the exact `chancmmt` XDR map the contract verifies. | Contract tested. Testnet deploy pending. |
| Market fit | 25 | For AI agent operators paying inference providers. Per-token cost control, one payee, no per-request fee, owner can reclaim unspent budget | Dashboard policy panel, channel rules, and the budget cap preset in the terminal. `docs/PLAN.md` has the user story. | Needs a real provider adapter after the hackathon. |
| Code quality | 20 | Pure core, thin HTTP shell, typed boundaries, honest limits | 31 Rust tests, clippy clean, 29 Vitest tests, frontend build, `llms.txt`, this file, `docs/BASE-RESEARCH.md` | Verified locally. See limits below. |

## AI screening checklist (DoraHacks build review)

DoraHacks and several 2026 hackathons screen submissions with an AI reviewer before human
judges. Keep the submission easy to verify:

- README states what works now and what does not. No claim without a command or a link.
- `llms.txt` gives the reviewer a short factual index of the repo.
- Exact run commands, no wallet needed for the demo, no API keys needed.
- Rubric table maps each criterion to a file and a test.
- Limits section names simulated close, scripted tokens, unaudited contract, and no deployed
  address yet. Judges cannot confirm what is hidden. Honest limits score better than a failed
  check.
- No copied Cardano code, no unrelated chains, no inflated metrics.

## 90 second judge path

1. Start the gateway: `cd server && npm ci && npm start`.
2. Start the dashboard: `cd frontend && npm ci && npm run dev`. Open
   http://127.0.0.1:5173/app/#/terminal
3. Press Run stream on "Explain MPP in one answer". Watch the meter, stream, and protocol
   trace. A receipt appears with the latest commitment and a SIMULATED CLOSE tag.
4. Press New run. Pick "Long answer: hit the cap" and press Run stream. The stream stops at
   200 tokens and 0.02 USDC. The receipt says Budget cap reached.
5. Press New run. Pick "Explain MPP in one answer", press Run stream, then press
   "Walk away mid-answer" after a few tokens. The receipt pays only for delivered tokens.
6. Open the channel page to see the commitment rows and the channel policy.
7. Optional: `cargo test` (31 tests) and `cd server && npm test` (29 tests).

## Proof table

Fill each row when the step is done. Empty rows stay empty in the submission until real.

| Proof | Value |
| --- | --- |
| Contract ID on testnet | not deployed yet |
| Open channel transaction | not deployed yet |
| Close / settle transaction | not deployed yet (demo marks close as SIMULATED) |
| Gateway demo tests | 29 passed locally (Vitest) |
| Contract tests | 31 passed locally (cargo test) |
| Clippy | clean (`cargo clippy --all-targets -- -D warnings`) |
| Frontend build | passes (`npm run build`) |
| Public demo URL | not published yet |
| Demo video | not recorded yet |

## Known limits (keep these in the BUIDL page)

- The channel contract is unaudited and derived from an unaudited upstream contract.
- The demo close is simulated. No testnet contract exists yet.
- Demo output comes from a scripted source. It is not live LLM inference.
- The gateway keeps sessions and stream rows in memory. A restart clears them.
- Wallet sign-in buttons on `site/signin.html` are placeholders.
- Per-token price is enforced by the gateway before each signature. The contract enforces the
  total session budget, one payee, and the owner refund path.
