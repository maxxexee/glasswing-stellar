# x402, Base, and Stellar research: what Glasswing copies

Research checked 2026-12-20. Sources are split into official Coinbase/Base/x402 material and
third-party prior art. Glasswing uses the official limits structure, not a toy cap.

## Official sources

### x402 protocol and transport

- x402 v2 HTTP transport specification:
  https://github.com/coinbase/x402/blob/main/specs/transports-v2/http.md
  - `PAYMENT-REQUIRED` carries a base64 `PaymentRequired` object on HTTP 402.
  - `PAYMENT-SIGNATURE` carries a base64 `PaymentPayload` on the retry.
  - `PAYMENT-RESPONSE` carries a base64 `SettlementResponse`.
  - Invalid payment maps to 400; failed payment maps to 402; success maps to 200.
- Official x402 Python SDK README (spend controls, policies, HTTP headers):
  https://github.com/coinbase/x402/tree/main/python/x402
  - Built-in spend controls run before policies.
  - Default recognized-asset ceiling is `$1` USD per payment unless raised or disabled.
  - Non-default tokens must be opted in with `allowed_assets`; caps can be atomic.
  - Policies (network preference, scheme preference) are separate from amount controls.
- Official Stellar x402 exact scheme:
  https://github.com/x402-foundation/x402/blob/main/typescript/packages/mechanisms/stellar/README.md
  and https://github.com/coinbase/x402/blob/main/specs/schemes/exact/scheme_exact_stellar.md
  - Network IDs are CAIP-2: `stellar:testnet` and `stellar:pubnet`.
  - Testnet USDC SAC: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
  - Pubnet USDC SAC: `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`.
  - `@x402/stellar` implements the `exact` scheme only, using Soroban token transfers and
    signed auth entries. It has no streaming scheme.

### Coinbase CDP x402 spend controls

- Quickstart for buyers, limiting spend for autonomous agents:
  https://docs.cdp.coinbase.com/x402/quickstart-for-buyers
- CDP SDK x402 module:
  https://docs.cdp.coinbase.com/x402/core-concepts/cdp-sdk
- Official guardrail types:
  https://github.com/coinbase/cdp-sdk/blob/main/typescript/packages/cdp-sdk/src/x402/guardrails/types.ts
- Official example:
  https://github.com/coinbase/cdp-sdk/blob/main/examples/typescript/x402/clients/payForApiWithSpendControls.ts

`SpendControls` fields in the official SDK:

| Field | Meaning |
| --- | --- |
| `maxAmountPerPayment` | Hard per-payment cap, atomic amount plus optional asset. If asset is set, it caps only that asset. |
| `maxCumulativeSpend` | Rolling cumulative cap. Asset is required because atomic units differ by token. |
| `maxCumulativeSpendWindow` | Rolling window such as `500ms`, `30s`, `5m`, `1h`, `24h`, `7d`, or milliseconds. |
| `allowedNetworks` | Network allowlist. |
| `allowedAssets` | Asset allowlist. |
| `allowedPayees` | Payee allowlist. Fee recipients and split payees must also pass. |
| `onApproachingLimit` | Callback when confirmed spend crosses a threshold. |
| `approachingLimitThresholds` | Fractions in `(0, 1]`; defaults to `0.8` and `0.95`. |
| `maxLedgerEntries` | Bound on the spend ledger; default 10,000 entries. |
| `store` | Durable `SpendStore`; default is in-memory and process-local. |

Official error codes include `per_payment_cap`, `cumulative_cap`, `already_applied`,
`configuration_invalid`, `ledger_capacity_exceeded`, `network_not_allowed`,
`asset_not_allowed`, `payee_not_allowed`, `amount_unparseable`, `malformed_requirement`, and
`max_timeout_exceeded`. `maxTimeoutSeconds` is capped at 3,600 seconds.

Official behavior details:

- Spend is recorded before the payment payload is created. If creation fails, the entry is
  removed. After a payload is transmitted, the SDK confirms it rather than trusting a
  self-reported failure, because a sent authorization can be redeemed independently.
- Cumulative checks serialise per asset so concurrent payments cannot both pass the cap.
- The SDK document explicitly says the default store is in-memory and production caps must use
  a shared durable backend across restarts and replicas.
- URL or host policy is separate from spend controls and belongs in a request hook.

### Agent wallet and Wallet MCP

- Agent wallet / Wallet MCP:
  https://docs.cdp.coinbase.com/x402/agentic-accounts/agentic-wallet
- Let your agent pay:
  https://docs.cdp.coinbase.com/ai-agents/coinbase-for-agents/let-your-agent-pay
- Agentic wallet MCP tools:
  https://docs.cdp.coinbase.com/agentic-wallet/mcp/mcp-tools/make-x402-request

Rules Glasswing mirrors:

- A dedicated agent wallet has its own address, balance, activity, and spending policy.
  It is not the owner's main wallet.
- There is no implicit starter allowance. The owner must save a spending limit first.
- The saved USD budget uses a rolling 24-hour window, not a calendar-day reset. Usage is shared
  across tools, clients, and supported networks for the same wallet.
- Pending operations reserve the shared budget before signing. An unpriced, unrecognized, or
  unbounded operation is refused.
- What counts includes sends, approvals and spending authorizations, swap input, and x402
  payments including prepaid-channel deposits. For channels, later voucher-only requests do
  not create another token outflow.
- Each x402 request also takes a tight `maxPayment` ceiling. For `upto`, the full escrow
  ceiling must fit the ceiling and the wallet budget even if less settles. For prepaid
  channels, the full new deposit must fit `maxPayment` and consumes the budget.
- The agent cannot raise its own limit. The update link is read-only and a person saves a new
  limit in wallet settings.
- Wallet MCP supports `exact`, `upto`, `auth-capture`, and `batch-settlement`. The first
  three are not streaming. `batch-settlement` is the closest model: a prepaid channel
  deposit, cumulative vouchers, and one claim.
- A Local Agent Wallet has no user spending limit, only per-address rate limits. That is why
  Glasswing keeps an on-chain session budget in the channel contract.

### Base Account Spend Permissions and Base x402 guidance

- Spend Permissions:
  https://docs.cdp.coinbase.com/wallets/using-wallets/spend-permissions
- Spend Permission Manager contracts:
  https://github.com/coinbase/spend-permissions
- Base paid service guidance:
  https://docs.base.org/build-on-base/accept-payments/call-a-paid-service.md
- Base Micropayments:
  https://docs.base.org/build-on-base/accept-payments/how-micropayments-work

Spend Permission fields: `account`, `spender`, `token`, `allowance`, `period`, `start`,
`end`, `salt`, and `extraData`. The manager at
`0xf85210B21cC50302F477BA56686d2019dC9b67Ad` is deployed on Base and other EVM networks.
Remaining allowance is read with `getCurrentPeriod`; permissions can be revoked.

Official docs distinguish:

- **Spend Permissions:** on-chain via smart contract, token spending on EVM, any account.
- **Policies:** off-chain via Coinbase TEE, any transaction type, EVM and Solana, accounts
  inside the CDP project only.

Base docs guidance for calling paid services: validate network, asset, per-request cap, and
session cap before signing; keep aggregate spend durable across processes; reject unsupported
schemes and assets; treat service output as untrusted input.

Product documentation note: Base docs now redirect several older pages. Base Account SDK
documentation moved to CDP under Coinbase Wallet SDK (package remains `@base-org/account`);
Base MCP moved to Wallet MCP; AgentKit is no longer documented, though the repo and packages
remain published.

### Coinbase CDP payment schemes

From https://docs.cdp.coinbase.com/x402/core-concepts/cdp-sdk and CDP server source:

- `exact`: fixed amount.
- `upto`: metered usage, maximum charge, actual may be lower; EVM/Solana only.
- `batch-settlement`: repeated requests reuse an off-chain voucher channel and one claim.
  CDP's simplified server supports this on EVM only. Its model matches Glasswing's channel.

## Third-party prior art (not official)

- `ElliottErhard/x402-stream`: independent Base/USDC streaming demo built for Brainwave
  2026. It uses EIP-3009 tranches and Multicall3 and is not a Stellar project.
- Superfluid: continuous per-second money streams.
- zerohash Streaming Acceptance: session authorization, price per unit, session cap.

From x402-stream Glasswing copies the UX shape: 402 challenge, live meter, protocol trace,
walk away mid-answer, receipt, one settlement per session, and honest simulation labels.

## Is this new for Stellar?

Short answer: it is a real twist on a known idea, not a new payment primitive.

Known before Glasswing:

- Streaming money and metered sessions: Superfluid continuous per-second streams and
  zerohash Streaming Acceptance session authorization, unit price, and session cap.
- x402 streaming UX and batching: x402-stream on Base and Base Micropayments netting calls
  every 60 seconds. CDP `batch-settlement` uses off-chain vouchers on EVM only.
- Payment channels with cumulative off-chain commitments: Stellar MPP channel mode and the
  upstream one-way-channel contract. `chancmmt` commitment signatures are existing MPP
  behavior.

Stellar status in the sources checked:

- Official `@x402/stellar` supports the `exact` scheme only: a fixed amount per request.
- MPP channel mode provides the channel and cumulative commitments, but not a per-token or
  per-second inference meter, session budget, or x402 spend-control stack.

Glasswing's twist:

- One Stellar MPP channel session billed per delivered token or per metered second.
- On-chain `max_amount` session budget added to the channel fork, one payee, one token.
- x402 v2 quote and spend controls on Stellar: wallet reservation, rolling cap, allowlists,
  and one close.
- Demo terminal with one proof per token or second, walk away, receipt, and limits view.

We found no existing Stellar project that combines these exact pieces in the sources we
checked. We do not claim this is the first streaming payment on Stellar or the first
per-token billing product.

## What Glasswing implements from the official structure

| Official rule | Glasswing implementation |
| --- | --- |
| x402 v2 transport and headers | `server/src/x402/protocol.ts`, `server/src/x402Routes.ts`. `GET /api/x402/item` returns 402 at the fixed item price; `GET /api/x402/stream` returns 402 at the session budget. A signed `PAYMENT-SIGNATURE` payload delivers the item or opens the stream. Failures return base64 `PAYMENT-RESPONSE` with `success: false`; item delivery returns success with the receipt's `settlementMode` and transaction hash. |
| Spend controls fields and error codes | `server/src/x402/policy.ts`, `types.ts`, `wallet.ts`. Same cap and allowlist shape and shared error codes. `maxTimeoutSeconds` capped at 3,600. |
| Rolling cumulative cap | `SpendTracker.spent` sums confirmed ledger entries inside the window. `AgentWallet` defaults to a 24-hour window when one is not set. |
| Pending operations reserve budget | `SpendTracker.reserve` holds the full session budget before the stream starts. A second session cannot reuse reserved funds. |
| Prepaid channel deposit counts once | One wallet reservation is held at open and one ledger entry is captured at close for delivered tokens or seconds. Meter vouchers do not add wallet debits. Unused reservation is released. |
| Durable spend cap | `SpendStore` seam, in-memory default, optional `JsonSpendStore` with atomic file replace via `X402_SPEND_STORE_PATH`. |
| No starter allowance | `AgentWallet` refuses construction without `maxCumulativeSpend`; `AgentWalletRegistry` refuses any wallet with no owner-saved policy. |
| Per-payment ceiling | x402 `accepts[].amount` is the full session budget. `maxAmountPerPayment` and the saved per-payment cap must allow it or the open is refused. |
| Agent cannot raise its own limit | `GET /api/x402/wallet` is read-only. Limits come from gateway configuration set by the operator. |
| On-chain hard cap | Soroban `max_amount` is fixed at channel open. `settle` and `close` reject commitments above it. One payee and one token are fixed at open. |
| Approaching-limit callbacks | `AgentWallet` fires thresholds once per crossing at 80% and 95%, matching the CDP default. |
| Streaming per token or second | MPP `chancmmt` commitments are signed per token or per metered second off chain; provider settles once. Streaming is Glasswing's layer, not an official x402 Stellar scheme. |
| Per-second meter | Scripted text is split into 25-word chunks. One chunk and one cumulative commitment arrive per second. Price, interval, and words per second are configurable. Budget cap and settlement match token mode. |
| Base fixed price paywall | `GET /api/x402/items` lists pre-made items. `GET /api/x402/item` quotes the exact price, checks a signed `glasswing.x402.item.open.v1` proof, charges the wallet once, and delivers the item with a receipt. This is the base x402 loop, not a differentiator. |

### What is deliberately different or not done

- The x402 scheme is named `glasswing-channel`. Its `extra.settlementModel` is
  `batch-settlement` because the flow is a prepaid channel plus cumulative vouchers. It is
  **not** the official EVM `batch-settlement` contract and **not** the official
  `@x402/stellar` `exact` scheme. A standard x402 Stellar client needs a custom scheme
  registration for it.
- The streaming close and the paywall item purchase call the channel contract `settle` and
  settle on chain when `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set. The paywall
  `PAYMENT-RESPONSE` then reports `settlementMode: "onchain"` and the transaction hash; the
  final SSE receipt does the same. The paid stream route sends the close settlement as a
  `PAYMENT-RESPONSE` HTTP trailer on a normal close.
- The rolling 24-hour budget is enforced off chain by the gateway wallet. The contract
  enforces the session `max_amount`, payee, and token. A period-based on-chain Spend
  Permission is future work.
- The demo wallet is configured by the gateway operator and held by the server for scripted
  signing. It is not a user-custodied wallet yet.
- `JsonSpendStore` assumes one writer process. Multi-process deployment needs a shared
  transactional store.
- Glasswing does not implement full x402 facilitator registration or the CDP hosted
  facilitator. Verification is local ed25519 signature and policy checks.
