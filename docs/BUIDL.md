# Glasswing BUIDL page

Ready-to-paste copy for the DoraHacks project page.

## Project name

Glasswing

## Tagline

x402 payments for AI agents on Stellar: pay once for an item or stream USDC per token or per second inside an on-chain session budget.

## Links

- Live app: https://glasswing.run
- Dashboard: https://glasswing.run/app/
- Stream terminal: https://glasswing.run/app/#/terminal
- Pay once page: https://glasswing.run/app/#/paywall
- Wallet sign-in: https://glasswing.run/signin.html
- Merchant chat: https://glasswing.run/app/#/chat
- API health: https://glasswing-stellar-api.brimble.app/api/health
- Repository: https://github.com/maxxexee/glasswing-stellar
- Contract explorer: https://stellar.expert/explorer/testnet/contract/CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED
- x402 protocol spec: https://github.com/maxxexee/glasswing-stellar/blob/main/docs/X402-LIMITS.md
- Demo video: https://youtu.be/R2AKFfhdOoA (live walkthrough, 2:30)

## Idea tier

Wild: Pay per token. Streaming micropayments for AI inference over MPP payment channels, metered by the second or by the token.

Medium fit: Agent wallet with real limits.

## Short description

Glasswing is the x402 payment layer for agents on Stellar. Agents buy fixed price items with one 402 payment, or stream USDC per token or per second to one inference provider through a Soroban payment channel whose session budget is fixed on chain.

## Long description

AI agents need to pay for small pieces of work without handing over an open wallet. Glasswing gives an agent two x402 paths on Stellar:

- Pay once for a fixed price item at 0.002 USDC. The client requests the item, receives HTTP 402 with `PAYMENT-REQUIRED`, signs one item proof, and retries with `PAYMENT-SIGNATURE`. The dashboard uses the same path with the server-held demo agent wallet signing the quote. The gateway verifies the quote, proof, wallet policy, and limits, settles once on the channel, delivers the item, and returns `PAYMENT-RESPONSE`.
- Merchant chat: verified merchant records carry a proof signed by the merchant's pay-to Stellar key. The chat route finds the merchant, runs the same 402 quote, proof, and retry flow from the demo agent wallet, and returns the receipt and item. The live channel contract also enforces policy caps, session key expiry and revoke, recovery role, and fee accrual and sweep.
- Stream inference per token or per second from a live model. The client reserves a 0.02 USDC session budget, then receives SSE events. The dashboard accepts any question from the user, or a reproducible preset; model output streams natively over SSE and each delivered token or metered second advances one cumulative ed25519 `chancmmt` commitment. Walking away settles only delivered units and releases the rest of the hold. The gateway claims the latest cumulative commitment on chain at close, and the proof strip shows the contract and latest settlement transaction.

The agent wallet saves a rolling 24 hour budget, per-payment cap, network, asset, and payee allowlists, 80% and 95% approaching-limit callbacks, and typed error codes. Wallets need an owner-saved policy before first use. The gateway enforces total session budget, price, and reservation rules. The Soroban channel contract enforces `max_amount`, one payee, one token, and the owner refund path. The live contract adds per-payment, fixed-period, and merchant caps, session key expiry and revoke, delayed recovery, and operator fee accrual and sweep.

## Built on Stellar

- Soroban payment channel contract in Rust with Soroban SDK 30. `settle` and `close` reject commitments above `max_amount` with `Error::CommitmentExceedsBudget`.
- Testnet USDC Stellar Asset Contract: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
- Stellar ed25519 wallet signatures for x402 item and stream proofs, off-chain commitments, and wallet sign-in.
- Testnet contract: `CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED`, deployed at ledger 6383364 with 25 bps fee terms, policy caps, session key controls, and a recovery role.
- Wallet sign-in supports Varial, xBull, Albedo, and LOBSTR.

## How to verify

1. Open https://glasswing.run/app/#/terminal. No wallet, API key, or funds are needed. Type your own question in "Ask the live model anything" and press Ask live model. Then run a per-second stream and press Walk away mid-answer. The proof strip links the contract and the latest settlement transaction.
2. Open https://glasswing.run/app/#/paywall and press Pay once. The browser requests a 402 quote, asks the demo agent wallet to sign the item proof, and retries with `PAYMENT-SIGNATURE`. The real signed x402 path returns the item and a receipt.
3. Open the Agent wallet limits panel and channel page to see the saved rolling limit, pending holds, ledger rows, prices, and channel policy.
4. Run the checks:

```sh
cargo test
cargo clippy --all-targets -- -D warnings
cd server && npm test && npm run typecheck
cd frontend && npm run build
cd server && npm run check:live
```

5. Read the contract and settles on Stellar Expert:
   https://stellar.expert/explorer/testnet/contract/CB6XWYTUK2YC4W6WYYEMC5PTURSTVUYIMUSMRLKDCYXCYBU7KUO2XTED

Proof rows and testnet transactions are in `docs/DORAHACKS.md`.

## Demo and limits

- Testnet only. No real funds. Paywall items are pre-made demo content.
- The channel contract is unaudited.
- The live model uses a free keyless OpenAI-compatible endpoint. The adapter works with any keyed OpenAI-compatible provider through `MODEL_BASE_URL`, `MODEL_API_KEY`, and `MODEL_NAME`.
- The model adapter requests streaming completions over SSE, with a JSON fallback. Token mode splits model output with the GPT o200k_base tokenizer and signs one commitment per real token. Second mode with the live model bills one unit per started wall-clock second that delivers output; scripted presets deliver 25 tokens per second. A model from another family can use a different tokenizer, so its own token count can differ slightly from the count billed here. Custom live prompts need `MODEL_BASE_URL` and `MODEL_API_KEY`; otherwise the prompt box is hidden and only scripted presets run.
- The x402 scheme `glasswing-channel` is custom to Glasswing. A standard x402 Stellar client needs custom scheme registration for it.
- Rolling 24 hour wallet limits live off chain in the gateway. The live channel contract enforces the session `max_amount`, payee, token, and owner `close_start` and `refund` calls. The live contract adds fixed-period caps and exact period state. The gateway signs payee settlements only; it has no owner refund signing key or refund action. Contract tests cover `close_start` and `refund`; no live refund has been run.
- Fee model: a hosted operator fee of 25 bps accrues in the channel contract, sweeps at 1 USDC, and is waived below that threshold on close. Self-hosted is 0 bps. Fee terms are fixed in the contract. The live channel charges 25 bps to the owner address and sweeps at 1 USDC. See `docs/FEES.md`.
- Signed merchant records are verified by the pay-to key. Custom records are kept in memory. The fee relay is disabled without `FEE_BUMP_SECRET_KEY` and has no auth or rate limit in this build.
- Active streams live in memory and end on restart. Settled sessions, receipts, channel rows, and the wallet ledger persist on the live deployment. Brimble runs one instance because the service mounts a persistent disk at `/data`; self-hosted replicas need a shared session and ledger store.
- Wallet sign-in uses real ed25519 signatures and gateway sessions. Browser wallet extension UI flows are untested with a real extension.
- The demo agent wallet is held by the server operator.

## Licenses

- Repository and gateway: MIT (`LICENSE`).
- Soroban channel contract: Apache License 2.0 (`contracts/glasswing-channel/LICENSE`), with upstream notice in `contracts/glasswing-channel/NOTICE`.

## Team

- Maxx, GitHub: https://github.com/maxxexee

## Repository structure

- `contracts/glasswing-channel`: Soroban channel contract.
- `server`: Express gateway with x402, limits, streaming, auth, and Stellar settlement.
- `frontend`: React dashboard for Pay once, stream terminal, channels, and limits.
- `site`: landing and sign-in pages.
- `docs`: judge map, protocol spec, proof table, and research notes.
