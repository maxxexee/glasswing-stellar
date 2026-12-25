# Glasswing x402 paywall, limits, and streaming protocol

Glasswing supports two x402 payment paths on Stellar:

1. **Fixed price item (base x402):** one 402 quote for one item at the exact price, one
   signed proof, one wallet debit, and one delivery with a success `PAYMENT-RESPONSE`
   header.
2. **Metered stream (extension):** one quote for a session budget, then an SSE stream where
   each delivered token or metered second advances a cumulative off-chain commitment.

Both paths use the same limits layer: an agent wallet with a saved rolling budget,
per-payment cap, allowlists, and pending reservations, plus the channel policy.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/x402/items` | Public list of fixed price items and demo mode flags. |
| `GET` | `/api/x402/item?itemId=...` | No payment header returns HTTP 402 with `PAYMENT-REQUIRED` at the exact item price. With `PAYMENT-SIGNATURE` and a valid item proof, returns the item with `PAYMENT-RESPONSE`, including the full receipt. |
| `POST` | `/api/demo/item-proof` | Signs one active item quote with the server-held demo agent wallet. Body `{ "itemId": "...", "paymentId": "..." }`. Returns `{ "paymentSignature": "..." }` for the dashboard retry. |
| `POST` | `/api/demo/item` | Trusted API-only demo path for one paywall item. Body `{ "itemId": "..." }`. Uses the same wallet limits without an HTTP signature. |
| `GET` | `/api/x402/stream?presetId=...&billingMode=token\|second&prompt=...` | No payment header returns HTTP 402 with `PAYMENT-REQUIRED`. With `PAYMENT-SIGNATURE` and a valid proof, opens the SSE stream. `billingMode` defaults to `token`. Use `presetId=custom&prompt=...` for a live prompt (1 to 500 characters); the prompt is bound into `resource.url` and the signed open intent. |
| `GET` | `/api/x402/wallet` | Read-only wallet policy, rolling spend, pending holds, and recent ledger rows. |
| `GET` | `/api/demo/stream?presetId=...&billingMode=token\|second&prompt=...` | Trusted demo path. Uses the same wallet limits without an HTTP signature. `billingMode` defaults to `token`. Supports `presetId=custom&prompt=...` when a model adapter is configured. |
| `GET` | `/api/sessions/:id` | Session view and settlement state. |
| `POST` | `/api/sessions/:id/settle` | Idempotent settle for delivered tokens or seconds. Also called by the client after walk away. |

## 402 quote

The response header `PAYMENT-REQUIRED` is base64 JSON (token mode example):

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
        "billingMode": "token",
        "pricePerTokenUnits": "1000",
        "pricePerTokenUsdc": "0.0001",
        "budgetUsdc": "0.02",
        "tokenDecimals": 7,
        "maxTokens": 200,
        "totalTokens": 81,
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

With `&billingMode=second`, `resource.url` includes the mode, the description says
per-second, and `extra` carries `billingMode: "second"`, `pricePerSecondUnits`,
`pricePerSecondUsdc`, `maxSeconds`, `totalSeconds`, and `tokensPerSecond` instead of the token
fields. The session budget and full reservation amount stay the same.

### Fixed price item quote

`GET /api/x402/item?itemId=mpp-flow` returns the same envelope with item terms:

```json
{
  "x402Version": 2,
  "error": "PAYMENT-SIGNATURE header is required",
  "resource": {
    "url": "/api/x402/item?itemId=mpp-flow",
    "description": "Fixed price item: MPP payment flow diagram",
    "mimeType": "image/svg+xml"
  },
  "accepts": [
    {
      "scheme": "glasswing-channel",
      "network": "stellar:testnet",
      "amount": "20000",
      "asset": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      "payTo": "G...",
      "maxTimeoutSeconds": 300,
      "extra": {
        "settlementModel": "batch-settlement",
        "settlement": "stellar-mpp-channel",
        "delivery": "single",
        "itemId": "mpp-flow",
        "itemLabel": "MPP payment flow diagram",
        "priceUsdc": "0.002",
        "priceUnits": "20000",
        "tokenDecimals": 7,
        "channelAddress": "C...",
        "commitmentKey": "G...",
        "paymentId": "uuid",
        "expiresAt": "epoch-ms"
      }
    }
  ]
}
```

Here `amount` is the item price, not a session budget. `extra.delivery` is `"single"`.
The demo catalog has two pre-made items: `mpp-flow` (`image/svg+xml`) and `x402-headers`
(`application/json`). Change the price with `PRICE_PER_ITEM_USDC` (default `0.002`).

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
billingMode=token
pricePerTokenUnits=...
maxTokens=...
tokenDecimals=...
nonce=...
expiresAt=...
resourceUrl=...
presetId=...
```

In second mode, the message has `billingMode=second`, followed by
`pricePerSecondUnits=...` and `maxSeconds=...` in place of the two token meter lines.

For a fixed price item, the signature covers the item message instead:

```text
glasswing.x402.item.open.v1
network=...
asset=...
payTo=...
amount=...
channelAddress=...
commitmentKey=...
itemId=...
tokenDecimals=...
nonce=...
expiresAt=...
resourceUrl=...
```

The payload envelope still uses `stellar-channel-open`.

For a custom live prompt, the quote `resource.url` includes the encoded prompt and
`extra.presetId` is `custom`. The signed open intent covers `resourceUrl`, so a payment
proof for one prompt cannot open a session for a different prompt.

Server checks before opening a session or delivering an item:

1. Base64 and schema of the payload.
2. Quote exists, is not expired, matches the requested preset or item, and matches
   `accepted`, `resource.url`, and `nonce`.
3. Ed25519 signature with `wallet` verifies over the canonical message for that path.
4. Wallet is registered with an owner-saved policy. Unknown wallets are refused with
   `wallet_not_configured`.
5. Policy allows the network, asset, and payee; the amount is at or under the per-payment cap;
   `maxTimeoutSeconds` is at or under 3600.
6. Rolling confirmed spend plus active holds plus this payment fits the saved limit. A
   stream reserves its full session budget before it starts. An item reserves its exact
   price, then captures that price once for the delivery.

## Item delivery lifecycle

- The dashboard Pay once button uses the signed flow: `GET /api/x402/item` returns 402 with a
  quote, the page calls `POST /api/demo/item-proof` with the item and `paymentId`, and the
  page retries `GET /api/x402/item` with `PAYMENT-SIGNATURE`. The server verifies the signed
  proof before delivery.
- HTTP 200 with the item `Content-Type` (`image/svg+xml` or `application/json`).
- Success `PAYMENT-RESPONSE` is base64 JSON with `success: true`, `transaction` (the channel
  settle transaction hash when on chain, empty when simulated), `network`, `payer`,
  `settlementMode` (`onchain` or `simulated`), and `receipt` for browser clients. With a
  channel and merchant key, the item commitment is cumulative on the channel and is claimed
  on the channel contract once.
- The exact item price is reserved, captured once, and recorded as one wallet ledger row.
- The channel activity ledger gets one row with billing mode `item`, unit index 1, and the
  item id. Item and stream close both settle on chain when the gateway has a channel and
  merchant key. An item purchase returns 409 `channel_busy` while a stream is live, and 502
  `settlement_failed` with the wallet untouched when the claim fails.
- Quotes are single-use: a replay returns 400 `challenge_invalid` and no extra debit.

## Stream lifecycle

- HTTP 200 with `Content-Type: text/event-stream`.
- First SSE event is `challenge`. In token mode each `token` event carries one real token;
  in second mode each `tick` event carries one metered second and the output that arrived in
  it. Scripted presets deliver 25 tokens per second; the live model bills real elapsed
  seconds that deliver output. Each event carries the new cumulative commitment.
- When the session ends, hits the budget, or the client aborts, the server settles with the
  latest commitment and captures delivered spend. The unused reservation is released.
- The final `receipt` event reports settlement. It carries `mode: "onchain"` and the
  transaction hash when `CHANNEL_CONTRACT` and `MERCHANT_SECRET_KEY` are set, and
  `mode: "simulated"` otherwise. Token mode reports `tokensDelivered`; second mode reports
  `secondsDelivered`.
- On a normal close the response also sends `PAYMENT-RESPONSE` as an HTTP trailer with
  `success: true`, `transaction` (tx hash or empty), `network`, `payer`, and `settlementMode`.
  The `Trailer: PAYMENT-RESPONSE` header is announced before the body. The final SSE receipt
  carries the same settlement for browser clients; raw HTTP clients can read the trailer.
- The wallet ledger gets one confirmed entry per settled session, not one per token or
  second.

## Spend controls

Implements these spend controls:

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
| demo state | Settled views, receipts, rows, and channel total persist with `DEMO_STATE_PATH`. Live streams are not persisted. |

## Errors

Blocked or malformed requests return JSON `{ code, message, details }`. Payment errors also
set `PAYMENT-RESPONSE` to base64 JSON with `success: false` and `errorReason`.

| Code | HTTP status |
| --- | --- |
| `payment_proof_invalid`, `challenge_invalid`, `malformed_requirement` | 400 |
| `invalid_preset`, `invalid_prompt`, `invalid_billing_mode`, `invalid_item` | 400 |
| `model_unavailable` (custom prompt without a configured model adapter) | 503 |
| `per_payment_cap`, `cumulative_cap`, `network_not_allowed`, `asset_not_allowed`, `payee_not_allowed`, `max_timeout_exceeded`, `wallet_not_configured` | 402 |
| Other spend control errors (`reservation_not_found`, `configuration_invalid`, `ledger_capacity_exceeded`) | 402 when raised before the stream starts; logged and closed if raised mid-stream |

## Fees

Operator fee terms are documented in `docs/FEES.md`. Hosted default is 25 bps of settled
merchant volume, accrued in the channel contract and swept at 1 USDC. Below the threshold,
the accrued fee is waived on close or refund. The fee is paid by the funder outside the
session `max_amount` and spending caps. The live channel charges 25 bps to the owner address,
accrues fees in contract storage, and sweeps at 1 USDC. Below 1 USDC accrued fees are waived
on close or refund.

## Limits

- Scheme is custom to Glasswing (`glasswing-channel`) with `batch-settlement` settlement
  model. A standard x402 Stellar client needs custom scheme registration for it.
- Paywall success sets `PAYMENT-RESPONSE` with the receipt's `settlementMode`,
  transaction hash, and full receipt. The x402 paid stream sends its close settlement in the
  final SSE receipt and in a `PAYMENT-RESPONSE` HTTP trailer on a normal close.
- Rolling budget is off chain in the gateway. The live channel contract enforces session
  `max_amount`, one payee, and one token. The live channel adds fixed-period, per-payment,
  and per-merchant caps, session key expiry and revoke, delayed recovery, and operator fee
  accrual and sweep.
- Merchant records and chat: signed records live in memory and reset on restart. Chat runs
  the real 402 quote, demo wallet proof, and signed retry flow. Fee relay route accepts one
  Soroban contract call and has no auth or rate limit in this build.
- The gateway signs payee settlements only. Contract tests cover owner `close_start` and
  `refund`; the gateway has no owner refund signing key or refund action, and no live refund
  was run.
- `JsonSpendStore` is single-writer, and active stream sessions live in gateway memory.
  Brimble runs one instance for this service because `brimble.toml` mounts a persistent
  disk at `/data`; Brimble scaling docs state that a project with a disk runs one instance.
  Self-hosted multi-process deployments need a shared session and transactional store.
- Limits are read-only from the API. An operator changes configuration and restarts; an agent
  cannot raise its own limit.
- Demo defaults: 0.0001 USDC per token, 0.004 USDC per second, 0.002 USDC per item, 0.02
  USDC session budget. The model adapter requests streaming completions over SSE with a JSON
  fallback. Token mode splits model output with the GPT o200k_base tokenizer and signs one
  commitment per real token. Second mode with the live model bills one unit per started
  wall-clock second that delivers output; scripted presets deliver 25 tokens per second. A
  model from another family can use a different tokenizer, so its own token count can differ
  slightly from the count billed. A custom prompt must be 1 to 500 characters; empty or
  oversized prompts return 400 `invalid_prompt`.
- The live model uses a free keyless OpenAI-compatible endpoint. The adapter works with any
  keyed OpenAI-compatible provider through `MODEL_BASE_URL`, `MODEL_API_KEY`, and
  `MODEL_NAME`.
- Paywall items are pre-made demo content.
- Browser wallet extension sign-in UI flows are untested with a real extension. The signature
  and session API is verified with generated keys.
