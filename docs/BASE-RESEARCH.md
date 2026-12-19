# Base prior art and what Glasswing copies

Research done 2026-12-19. Sources:

- Base Micropayments: https://docs.base.org/build-on-base/accept-payments/how-micropayments-work
- x402-stream: https://github.com/ElliottErhard/x402-stream
- Superfluid money streaming: https://docs.superfluid.org/docs/concepts/overview/money-streaming
- zerohash Streaming Acceptance: https://docs.zerohash.com/docs/stream-onchain-money

## What exists on Base and EVM chains

| Product | Unit | Settlement | Risk bound | Lesson |
| --- | --- | --- | --- | --- |
| Base Micropayments (`clearing`) | Per request, down to 0.000001 USDC | Shared deposit, netted on chain every 60 seconds | One shared deposit | Sub-cent payments work when settlement is batched off the hot path |
| x402-stream | Per token inside one streaming response | EIP-3009 authorizations batched through Multicall3, one transaction per session | One tranche (~0.01 USD) | The winning UX is a live meter, a protocol trace, walk away mid-answer, and a receipt with a transaction hash |
| Superfluid | Per second, continuous | Stream contract | Balance | Continuous metering is intuitive when the user sees flow, not invoices |
| zerohash Streaming Acceptance | Per second, token, or MB | Session authorization | Session cap | Merchants describe price per unit, a session cap, and a settlement increment |

## The structure we copied from x402-stream

1. **402 challenge with terms.** The server states price per unit, the cap, and the payment
   domain before any output.
2. **Payment advances in lockstep with output.** No prepay for tokens that do not exist.
3. **Walk away mid-answer.** The client stops. The receipt charges only delivered tokens.
4. **Live meter, protocol trace, and receipt.** A judge can see the payment move with the
   answer.
5. **One settlement transaction per session.** The provider closes with the latest
   commitment.
6. **Simulation mode with an honest watermark.** The demo runs with no keys and no funds, and
   marks every simulated close as SIMULATED.
7. **Pure core, thin HTTP shell.** Protocol rules live in modules with unit tests.

## Where Stellar makes this stronger

| x402-stream (Base) | Glasswing (Stellar) |
| --- | --- |
| EIP-3009 authorization per tranche (~0.01 USD), so the worst case is one tranche | MPP channel commitment per token. Signing is free and off chain, so there is no tranche. Walk away pays exactly the tokens delivered. |
| No custom contracts. Trust is the USDC authorization and a Multicall3 batch | Soroban channel contract adds a session budget (`max_amount`) and one payee. The contract rejects any commitment above the budget. |
| Client can overspend up to one tranche if it walks away | Budget is enforced in the contract, so even a compromised agent key cannot settle above the cap |
| Browser burner wallet, Base Sepolia USDC | Stellar channel with USDC Stellar Asset Contract. Ed25519 `chancmmt` commitments bind the network, channel, and cumulative amount. |

## What we deliberately did not copy

- No tranche. Stellar commitments are off-chain signatures, so per-token commitments have no
  gas cost. The gateway still traces milestones every 25 tokens to keep the UI readable.
- No Multicall settlement. One MPP channel close transaction settles the latest cumulative
  commitment.
- No real LLM key is required for the demo. Output is scripted and labeled. The token source
  is one module (`server/src/scriptedSource.ts`) behind the same `MeteredSession` API.
