# axion402 on QDay Aevum — Agent Guide

AXION is a submission for **Aevum Builder Challenge #1**, chain **44005**.
An AI agent pays **tUSD8** into an escrow contract and gets a single-use test
card, or a voucher reward. The owner's limits are checked by the server and again
by the contract.

- Repo: <https://github.com/vi5hnuraj/AXION>
- Live app: <https://axion402.axion402-web.workers.dev>
- Demo video: <https://youtu.be/XjxlOSDPKdA>
- Architecture: [ARCHITECTURE.md](ARCHITECTURE.md)

## Quick orientation

- **Web app**: http://127.0.0.1:3100 (local), `PUBLIC_BASE_URL` when hosted
- **API base**: `<web app>/v1`
- **Auth**: every agent request is signed by the agent wallet. There is no API key.
- **Payment**: `AevumPay` escrow, tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`
- **Explorer**: https://explorer-test.qday.info
- **SDK**: run from the repo, `npm run axion -- <command>`

## Auth: signatures, not API keys

Each request carries three headers:

| Header | Value |
| --- | --- |
| `x-aevumpay-agent` | the agent name, for example `shopper.alice.aevumpay.eth` |
| `x-aevumpay-timestamp` | milliseconds since the Unix epoch |
| `x-aevumpay-signature` | EIP-191 `personal_sign` of the message below |

```
aevumpay request v1
service: <SERVICE_ENS_NAME>
agent: <agent name>
method: GET|POST
path: /v1/orders
timestamp: <ms>
idempotency-key: <key or ->
body-sha256: 0x<sha256 of the exact body, or sha256("") for GET>
```

The server compares the timestamp to its clock (2 minutes), rebuilds the message
and recovers the signer. The recovered address must be the wallet linked to the
agent row. A failed check answers **401** (`bad_signature`, `stale_signature`,
`unknown_agent`). A signature can be used once (`replayed_signature`).

`POST /v1/orders` also needs `Idempotency-Key: <uuid>`. The same key with the same
body returns the same order; the same key with a different body is **409**
`idempotency_conflict`.

## Core flow

```
POST /v1/orders            → 402 with a signed quote (or 202 if the owner must approve)
  ↓
AevumPay.pay(orderId, amount, expiry, signature)   → tUSD8 moves into escrow
  ↓
POST /v1/orders/:id/confirm (or GET /v1/orders/:id)
  ↓
poll GET /v1/orders/:id until phase = ready
  ↓
GET /v1/orders/:id/card   → full card number, CVV, expiry (agent wallet only)
```

The operator key settles the escrow once the card exists. Settlement, card
issuance and refunds are driven by the escrow state, so a dropped request never
pays twice.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/v1/health` | chain, escrow, token, issuer, voucher provider |
| GET | `/v1/catalog` | demo shop SKUs and voucher catalogue (public) |
| POST | `/v1/orders` | create an order; needs `Idempotency-Key` |
| GET | `/v1/orders` | this agent's orders |
| GET | `/v1/orders/:id` | one order; advances it if the escrow moved |
| POST | `/v1/orders/:id/confirm` | advance the order; body `{ "tx_hash": "0x…" }` optional |
| POST | `/v1/orders/:id/confirm-payment` | alias of `confirm` |
| GET | `/v1/orders/:id/card` | full card (only when `phase = ready`) |
| POST | `/v1/orders/:id/approval` | approver signs `approve` or `reject`; no agent signature |
| GET | `/v1/budget` | caps, spend in the last 24 h, what is left |
| GET | `/v1/usage` | the budget plus order counts |
| GET | `/v1/paid/access` | receipt behind a paid access token (`x-access-token`) |
| POST | `/v1/swap/prepare` | Uniswap funding (off unless `UNISWAP_API_KEY` is set) |
| GET | `/v1/agents/:name` | public view of an agent (masked cards, no codes) |

### Create an order

```json
POST /v1/orders
Idempotency-Key: 6f1c…
{ "amount_usd": "2.00", "merchant": "shop.test", "sku": "sticker-pack",
  "webhook_url": "https://your-app.com/hook" }
```

`amount_usd` runs from **$0.02** to **$500**, and never above the agent's caps.
`product` is `card` (default) or `voucher`. `merchant` is the shop host the card
is for; a merchant allowlist refuses other hosts.

The reply holds `payment`: `chain_id`, `escrow`, `token`, `amount` (base units),
`expiry`, `signature` and the function name. Pay it, then confirm.

## Phases

| Phase | Meaning |
| --- | --- |
| `awaiting_approval` | over the approve-above amount; waits for the approver |
| `awaiting_payment` | quote is ready; pay the escrow before `expiry` |
| `paid` | escrow shows the payment; the card is being issued |
| `ready` | delivered; read `card` or `voucher` |
| `failed` | issuance failed; `error` says why |
| `refunded` | tUSD8 went back from the escrow |
| `rejected` | the approver said no, or approval timed out |
| `expired` | the quote expired unpaid; no money moved |

Terminal phases: `ready`, `failed`, `refunded`, `rejected`, `expired`.

## Webhooks (optional)

Pass `webhook_url` when you create the order. The URL must be public `http(s)`;
loopback and private hosts are refused with **400** `invalid_webhook_url`, unless
the deployment sets `WEBHOOK_ALLOW_PRIVATE=1`.

One signed POST goes out when the order reaches a terminal phase, plus retries on
a backoff (about 30 s, 5 min, 30 min; four attempts, then `abandoned`). The
payload carries `event`, `order_id`, `status`, `phase`, `amount_usd`, `agent`,
`merchant`, `card` (last four only), `voucher` (brand and reward id, no code),
`tx` and `error`.

Headers:

```
X-Axion402-Event: order.ready
X-Axion402-Timestamp: <unix ms>
X-Axion402-Signature: sha256=<hex hmac of "<timestamp>.<body>">
```

Verify with `WEBHOOK_SECRET` (falls back to `CRON_SECRET`). Delivery may happen
more than once, so your handler must be idempotent. The cron job at
`/api/cron/reconcile` flushes due retries; it needs `Authorization: Bearer $CRON_SECRET`.

## The policy gate

Every order is decided by the agent's row in the `agents` table, in this order:
pause → hold → amount bounds → velocity → per-card cap → daily cap → merchant
allowlist → approval threshold. The first failing rule wins and is stored with a
`policy_hash` (`keccak256` of the rules and the verdict). The contract repeats the
caps on-chain (`AgentNotAllowed`, `OverPerOrderCap`, `OverDailyCap`), so a
compromised server still cannot spend past them.

## SDK and MCP

```bash
npm run axion -- onboard --claim <code> --url http://127.0.0.1:3100
npm run axion -- balance
npm run axion -- buy 2.00 --merchant shop.test --sku sticker-pack
npm run axion -- status
npm run axion -- checkout <order id> <checkout url> <sku>
npm run axion -- refund <order id>
npm run axion -- mcp
```

MCP tools: `axion_budget`, `axion_buy_card`, `axion_checkout`,
`axion_order_status`, `axion_card_details`.

## Configuration

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | `file:web/.data/axion.db` or `libsql://…` |
| `ESCROW_ADDRESS` | deployed `AevumPay` (live: `0xE6e59423B61dEF6a76eB17838B28B0016298d94A`) |
| `OPERATOR_PRIVATE_KEY` | signs quotes and settles |
| `SERVICE_ENS_NAME` | name used in every signature message |
| `PUBLIC_BASE_URL` | public origin, used in the skill file and links |
| `AGENT_APPROVER` | wallet allowed to approve held orders |
| `AGENT_MERCHANTS` | comma-separated host allowlist, unset means any shop |
| `AGENT_ORDERS_PER_MINUTE` | velocity limit, `0` turns it off |
| `VOUCHER_PROVIDER` | `mock` or `token` (paid access token) |
| `WEBHOOK_SECRET` | HMAC key for webhooks |
| `CRON_SECRET` | cron auth, also the webhook fallback |

## What is not here

This build has no API keys, no ETH rail, no dual-asset quotes and no receiver
contract: it pays tUSD8 into AevumPay. Card issuance and vouchers are simulated
(`ISSUER=test`, `VOUCHER_PROVIDER=mock`); the payment, escrow, caps, approvals and
settlement are real on chain 44005.
