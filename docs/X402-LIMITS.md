# Glasswing x402 limits and streaming protocol

Glasswing adds two layers on top of a Stellar MPP channel:

1. **Limits layer:** an agent wallet with a saved rolling budget, per-payment cap, allowlists,
   and pending reservations, plus an on-chain channel budget.
2. **Streaming layer:** an x402 v2 quote and signed open proof, then an SSE stream where each
   token advances a cumulative off-chain commitment and the provider settles once.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/x402/stream?presetId=...` | No payment header returns HTTP 402 with `PAYMENT-REQUIRED`. With `PAYMENT-SIGNATURE` and a valid proof, opens the SSE stream. |
| `GET` | `/api/x402/wallet` | Read-only wallet policy, rolling spend, pending holds, and recent ledger rows. |
| `GET` | `/api/demo/stream?presetId=...` | Trusted demo path. Uses the same wallet limits without an HTTP signature. |
| `GET` | `/api/sessions/:id` | Session view and settlement state. |
| `POST` | `/api/sessions/:id/settle` | Idempotent settle for delivered tokens. Also called by the client after walk away. |

## 402 quote

The response header `PAYMENT-REQUIRED` is base64 JSON:

```json
{
  "x402Version": 2,
  "error": "PAYMENT-SIGNATURE header is required",
  "resource": {
    "url": "/api/x402/stream?presetId=explain",
    "description": "Per-token streamed answer: Explain MPP in one answer",
    "mimeType": "text/event-stream"
  },
  "accepts": [
    {
      "scheme": "glasswing-channel",
      "network": "stellar:testnet",
      "amount": "200000",
      "asset": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      "payTo": "G...",
      "maxTimeoutSeconds": 300,
      "extra": {
        "settlementModel": "batch-settlement",
        "settlement": "stellar-mpp-channel",
        "transport": "sse",
        "presetId": "explain",
        "pricePerTokenUnits": "1000",
        "pricePerTokenUsdc": "0.0001",
        "budgetUsdc": "0.02",
        "tokenDecimals": 7,
        "maxTokens": 200,
        "totalTokens": 75,
        "channelAddress": "C...",
        "commitmentKey": "G...",
        "paymentId": "uuid",
        "expiresAt": "epoch-ms"
      }
    }
  ]
}
```

`amount` is the full session budget. The quote is single-use and expires in 5 minutes.
Each quote has a unique `paymentId`.

## Signed open proof

Send `PAYMENT-SIGNATURE` with base64 JSON:

```json
{
  "x402Version": 2,
  "resource": { "...": "echo of quote resource" },
  "accepted": { "...": "echo of the accept object" },
  "payload": {
    "type": "stellar-channel-open",
    "wallet": "G...",
    "nonce": "quote paymentId",
    "signature": "128 hex chars"
  }
}
```

The wallet signs a UTF-8 newline message with `glasswing.x402.open.v1` followed by these
fields in order:

```text
glasswing.x402.open.v1
network=...
asset=...
payTo=...
amount=...
channelAddress=...
commitmentKey=...
pricePerTokenUnits=...
maxTokens=...
tokenDecimals=...
nonce=...
expiresAt=...
resourceUrl=...
presetId=...
```

Server checks before opening a session:

1. Base64 and schema of the payload.
2. Quote exists, is not expired, is for the requested preset, and matches `accepted`,
   `resource.url`, and `nonce`.
3. Ed25519 signature with `wallet` verifies over the canonical message.
4. Wallet is registered with an owner-saved policy. Unknown wallets are refused with
   `wallet_not_configured`.
5. Policy allows the network, asset, and payee; the amount is at or under the per-payment cap;
   `maxTimeoutSeconds` is at or under 3600.
6. Rolling confirmed spend plus active holds plus this session's full amount fits the saved
   limit. The full amount is reserved before the stream starts.

## Stream lifecycle

- HTTP 200 with `Content-Type: text/event-stream`.
- First SSE event is `challenge`, then one `token` event per delivered token, each with the
  new cumulative commitment.
- When the session ends, hits the budget, or the client aborts, the server settles with the
  latest commitment and captures delivered spend. The unused reservation is released.
- The final `receipt` event marks settlement as `simulated` until the contract is deployed.
- The wallet ledger gets one confirmed entry per settled session, not one per token.

## Spend controls

Mirrors the official CDP `SpendControls` fields where shared:

| Field | Glasswing behavior |
| --- | --- |
| `maxAmountPerPayment` | Atomic cap with optional asset. Demo default is the session budget (`DEMO_BUDGET_USDC`). Override with `X402_MAX_PER_PAYMENT_USDC`. |
| `maxCumulativeSpend` | Required asset plus atomic rolling limit. Default 1 USDC; override with `X402_MAX_CUMULATIVE_USDC`. |
| `maxCumulativeSpendWindow` | Default `24h`; override with `X402_MAX_CUMULATIVE_WINDOW`. |
| `allowedNetworks` | `stellar:testnet`, `stellar:pubnet`, or `stellar:local` for local runs. |
| `allowedAssets` | Configured token contract or the official Stellar testnet/pubnet USDC contract. |
| `allowedPayees` | The demo provider address. |
| `approachingLimitThresholds` | `[0.8, 0.95]`; callback fires once per crossing. |
| `store` | In-memory by default; optional JSON file at `X402_SPEND_STORE_PATH`. |

## Errors

Blocked or malformed requests return JSON `{ code, message, details }`. Payment errors also
set `PAYMENT-RESPONSE` to base64 JSON with `success: false` and `errorReason`.

| Code | HTTP status |
| --- | --- |
| `payment_proof_invalid`, `challenge_invalid`, `malformed_requirement` | 400 |
| `per_payment_cap`, `cumulative_cap`, `network_not_allowed`, `asset_not_allowed`, `payee_not_allowed`, `max_timeout_exceeded`, `wallet_not_configured` | 402 |
| Other spend control errors (`reservation_not_found`, `configuration_invalid`, `ledger_capacity_exceeded`) | 402 when raised before the stream starts; logged and closed if raised mid-stream |

## Limits

- Scheme is Glasswing custom (`glasswing-channel`), modeled on `batch-settlement`. It is not
  the official EVM batch contract and not `@x402/stellar` `exact`.
- Success `PAYMENT-RESPONSE` waits for the real on-chain close.
- Rolling budget is off chain in the gateway. The contract enforces session `max_amount`,
  one payee, and one token.
- `JsonSpendStore` is single-writer. Multi-process deployments need a shared transactional
  store.
- Limits are read-only from the API. An operator changes configuration and restarts; an agent
  cannot raise its own limit.
