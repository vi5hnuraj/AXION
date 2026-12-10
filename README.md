# Axion402 on QDay Aevum

Prepaid, capped, refundable payments for AI agents, in **tUSD8** on **QDay Aevum
Testnet (chain 44005)**.

An agent asks for something, the server checks its rules, the seller signs an
invoice, and the agent pays it on-chain. The contract holds the money until the
seller delivers, then settles it or refunds the agent. Every agent has an
on-chain per-order cap, a daily cap, and a kill switch.

This repo is the Axion402 product ported to Aevum for **Aevum Builder Challenge #1**.
The card and voucher issuers are still simulated: on Aevum, the money movement is
the real part.

## QDay links

Official QDay links, as published by the QDay team:

| What | Link |
| --- | --- |
| Website | https://qday.io/ |
| Docs / guide | https://community.qday.io/guide/ |
| Whitepaper | https://community.qday.io/guide/qday-whitepaper.html |
| GitHub | https://github.com/qday-io |
| Portal dashboard | https://portal.qday.io/zh-HK/dashboard |
| X (Twitter) | https://x.com/QDayOfficial |
| Telegram announcements | https://t.me/qday_official_group |

Testnet endpoints this project uses: RPC `https://rpc-test.qday.info`,
explorer `https://explorer-test.qday.info`, faucet (tQDAY and tUSD8)
`https://faucet.qday.info/en`. Chain id `44005`.

## Problem

Agents can now decide to buy things. The hard part is not the payment, it is
giving an autonomous program money without handing over the wallet.

- **Runaway spend.** A bug or a prompt injection loops a purchase call.
- **No refund path.** The agent pays, the seller never delivers, the money is gone.
- **No paper trail.** Nobody can prove what the agent was allowed to buy.

Axion402 puts the rules in the contract, not in the agent's prompt.

## Architecture

```
      AGENT                         SERVER                         CHAIN (Aevum 44005)
  ┌──────────┐   signed request  ┌──────────────┐
  │ wallet   │ ────────────────► │ rules check  │  AevumPay.sol
  │ + MCP    │                   │ agent row    │   setAgentLimit(agent, per, daily)
  └──────────┘ ◄── 402 + invoice ┤ quote signing│   pay(orderId, amount, expiry, sig)
        │                        └──────────────┘     ├─ active + caps
        │  approve tUSD8 + pay                          ├─ seller signature
        └─────────────────────────────────────────────► ├─ pull tUSD8 into escrow
                                                        └─ emit Paid
                       settle()      → treasury
                       refundBySeller() / refund() → agent
```

| Piece | Where | What it does |
| --- | --- | --- |
| `evm/contracts/AevumPay.sol` | chain | Escrow, EIP-712 invoice check, caps, revoke |
| `backend/` | server | Rules, orders, approvals, refunds, cron |
| `web/` | Next app on Cloudflare/Node | Landing page, agent pages, dashboard, demo shop |
| `core/` | shared | Types, money math, policy, quote signing |
| `sdk/` | agent side | `AxionClient`, `Payer`, CLI, MCP server |
| `scripts/dev-local.ts` | local | One command: chain + server + two seeded orders |

## Rules: what changed on Aevum

There is no name registry on Aevum, so the rules live in the agent row:

- The agent's rules (per-order cap, daily cap, approval threshold, merchant list)
  live in the `agents` row the owner creates in the dashboard, read by
  `backend/src/agent-registry.ts`.
- The same numbers are written to the contract as `setAgentLimit`. The contract
  enforces them on every payment, so the agent cannot raise them.
- Freezing an agent is `revokeAgent` on-chain. It stops payments in the same block.
- Refunds: the seller can refund at any time; the agent can refund itself after
  30 minutes without delivery.

## Policy gate (the server half of the rule book)

Before the server signs an invoice it runs one ordered rule list. The first rule
that fails wins, and anything missing or unreadable refuses (fail closed).

| Rule | Refuses when |
| --- | --- |
| `policy_missing` / `policy_corrupt` | the agent row has no limits, or has values it cannot read |
| `agent_paused` / `parent_paused` | the owner turned the agent off |
| `amount_out_of_bounds` | the amount is under $0.02 or over $500 |
| `velocity` | the agent made `AGENT_ORDERS_PER_MINUTE` orders already in the last 60 seconds (default 6, `0` turns it off) |
| `card_cap` | the amount is over the per-order cap |
| `daily_cap` | the amount would pass the daily cap |
| `merchant_not_allowed` | the shop is outside `AGENT_MERCHANTS` |
| `approval_required` | the amount is over the approve-above amount, so the owner's approver must sign |

Every verdict is stored with a **policy hash**: `keccak256` of the agent name, its
wallet, the amount, the merchant, the rule records, the orders in the window and
the verdict. The order view and the receipt carry it, so a judge or a buyer can
recompute it and see that the server used the rules it says it used.

`AGENT_MERCHANTS`, `AGENT_APPROVER` and `AGENT_ORDERS_PER_MINUTE` are the three
switches for this gate. The same caps are on-chain, so a compromised backend still
cannot spend past the contract limits.

## Paid access: a real thing to buy with tUSD8

Vouchers are not only gift cards. With `VOUCHER_PROVIDER=token` the fulfilment for
a voucher order is a **signed access token** (`axp_…`, HMAC-SHA256). The agent pays
tUSD8 into escrow, the server issues the token once the money is in, and the agent
trades that token for a receipt at a gated endpoint:

```bash
curl -H "x-access-token: axp_…" http://127.0.0.1:3100/v1/paid/access
```

It answers with the order's phase, `pay_tx`, `settle_tx`, the verified flags and the
`policy_hash`. A forged or expired token gets **401 `invalid_token`**. Nothing behind
the endpoint is simulated: the payment is on-chain and the receipt is the chain state.

Live run on Aevum: order `0x51d2f4…79d979`, 0.50 tUSD8,
[pay](https://explorer-test.qday.info/tx/0x6ba81de953fbc2381b2d7bde1802aec94a12205a41c605c24fee498c965888cb) ·
[settle](https://explorer-test.qday.info/tx/0x25651416c5e481a92cdfcdad71c24c4c24d018fae07b8311240001e7dd383b97).
The endpoint answered 200 with `policy_hash 0xa466d1…20cb5`, and the same token with
four changed characters answered 401.

## Agent API

Every request is signed by the agent wallet (`x-aevumpay-agent`, `-timestamp`,
`-signature`), so there are no API keys. The full contract is in `AGENTS.md`.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/orders` | create an order; needs `Idempotency-Key` |
| GET | `/v1/orders/:id` | one order, advanced from the escrow state |
| POST | `/v1/orders/:id/confirm` | confirm a payment (alias: `/confirm-payment`) |
| GET | `/v1/orders/:id/card` | full card, agent wallet only |
| GET | `/v1/budget` | caps and spend in the last 24 h |
| GET | `/v1/usage` | budget plus order counts |
| GET | `/v1/paid/access` | receipt behind a paid access token |

## Webhooks

Pass `webhook_url` on `POST /v1/orders` and the server sends one signed POST when
the order reaches a final phase (`order.ready`, `order.failed`, `order.refunded`,
`order.rejected`, `order.expired`). Retries run on a backoff (30 s, 5 min, 30 min;
four attempts, then abandoned) and the cron job flushes anything still due.

```
X-Axion402-Event: order.ready
X-Axion402-Timestamp: <unix ms>
X-Axion402-Signature: sha256=<hmac of "<timestamp>.<body>">
```

The payload carries the order id, phase, amount, masked card (last four only),
voucher brand and id, the transaction hashes and any error. Private and loopback
URLs are refused with `invalid_webhook_url` unless `WEBHOOK_ALLOW_PRIVATE=1`.

Live run on Aevum: order `0x3cfcfb71…`, 0.02 tUSD8, one delivery,
`event: order.ready`, HMAC checked against `WEBHOOK_SECRET` (match), card `•••• 0049`.

## Core flow

1. Owner creates an agent, enrolls it (one setup code, signed by the agent wallet).
2. Agent `POST /v1/orders`. Server checks the rules and answers **402** with an
   invoice the seller signed (EIP-712, 5 minute expiry).
3. Agent approves tUSD8, then calls `pay`. Contract checks caps and signature,
   then pulls the money into escrow.
4. Server delivers (simulated card or voucher), then calls `settle`.
5. If delivery fails or the agent is revoked mid-order, the order is refunded on-chain.

## Network

| Field | Value |
| --- | --- |
| Network | QDay Aevum Testnet |
| Chain ID | `44005` (`0xABE5`) |
| RPC | `https://rpc-test.qday.info` |
| Explorer | `https://explorer-test.qday.info` |
| Faucet | `https://faucet.qday.info/en` |
| Gas token | `tQDAY` (18 decimals) |
| Payment token | `tUSD8` `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals) |
| Solidity | `0.8.28`, `evmVersion: shanghai` (Aevum is Shanghai, not Cancun) |

## Run it locally (no key, no faucet)

```bash
npm install
npm run dev:local
```

This starts a local chain, deploys `AevumPay`, enrolls the demo agent, starts the
web app on <http://127.0.0.1:3100>, and seeds one card order plus one reward
order. Both are paid in tUSD8 and settled by the contract.
`npm run dev:local -- --no-seed` skips the seeded orders.

## Deploy to Aevum testnet

```bash
cp .env.example .env.local     # DEPLOYER_PRIVATE_KEY, AGENT_ADDRESS, AEVUM_RPC_URL
npm run deploy:aevum           # deploys AevumPay, enrolls the agent, prints the address
```

The deployer needs tQDAY for gas and tUSD8 for demo orders:

- tQDAY: <https://faucet.qday.info/en> (5 per claim, 24 h)
- tUSD8: 1 per claim, 24 h cooldown, so keep demo amounts small

Then set `ESCROW_ADDRESS`, `USDC_ADDRESS` (the tUSD8 address), `OPERATOR_PRIVATE_KEY`,
`AGENT_REGISTRY=db` and deploy the web app as you normally would (Cloudflare
Worker, Vercel, or a Node host).

Sign an invoice for the agent by hand:

```bash
npm run invoice -- --agent 0xAgent --amount 0.75 --id inv-001 --minutes 30
```

## Tests

```bash
npm run test:evm     # 16 Hardhat tests: escrow rules, caps, revoke, refunds
npm test             # unit tests: orders, policy, money, signing, HTTP, SDK
npm run typecheck
```

## Live deployment

Chain 44005, token tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`.

| What | Address / link |
| --- | --- |
| AevumPay contract | `0xE6e59423B61dEF6a76eB17838B28B0016298d94A` |
| Deploy tx | https://explorer-test.qday.info/tx/0xc7bb030ef4fec329fe4c1cbf037a1738d532738a89cf15aa6535a06e127ca237 |
| Enroll tx (`setAgentLimit`) | https://explorer-test.qday.info/tx/0x15fe7f7ae97bcfb7db0e467b81ff8d316e852ca5722701dbd1f03a5229eeeca1 |
| First `pay` tx (0.50 tUSD8) | https://explorer-test.qday.info/tx/0x1bcda666d5cd82368acc10e9f13370de409c23dbee134f66e237f8fc269ac397 |
| Settle tx | https://explorer-test.qday.info/tx/0xd9c262b7ba7b2410a919c21b55ecac59199af11221eb377d274f7dfb26c84dd2 |
| 2-cent card `pay` tx (0.02 tUSD8, order `0xf387bf…a2bb37`) | https://explorer-test.qday.info/tx/0x405974d037cad6ea4a8864df8eb88cb52a107683f456fbd02b79f0633a41d869 |
| 2-cent card settle tx | https://explorer-test.qday.info/tx/0xed0b1a8f33e0651bfb400d648a74d8ada881140e6902ae6ec6d6794ffbc4c326 |
| Held order approved, then paid (order `0x7e170f…8c5`) | [pay](https://explorer-test.qday.info/tx/0x61bd12f570180c1f2876b4309e3da7b1fba156c7922db9576ab8c1f24c5dcc12) · [settle](https://explorer-test.qday.info/tx/0x63730ae645f77bafd8d0d6fa7b7d6852faeba76bc2ac8eda90a4805724f50518) |
| Web app | _local: http://127.0.0.1:3100_ |

## Safety proofs (live on Aevum)

Run `npm run proof:safety` to repeat these. Each one sends a real transaction, so
the status on the explorer is the proof.

| Control | What happens | Explorer |
| --- | --- | --- |
| Kill switch | `revokeAgent` sets the agent to inactive, and the next payment reverts with `AgentNotAllowed` | [revoke](https://explorer-test.qday.info/tx/0x6637d6c038f183720d689af322652c2538c80521aea21c24144d43ffd26eaf1d) · [blocked payment (reverted)](https://explorer-test.qday.info/tx/0x634c47fed098d55181efd494dc92c4d5510b7c2fd0a6970846cbb19f96307209) |
| Per-order cap | a 1.50 tUSD8 payment against a 1.00 tUSD8 cap reverts with `OverPerOrderCap` | [reverted](https://explorer-test.qday.info/tx/0x61587e281ef190b1423ae45018362af06c0adeb2d964d79c25095de567124b67) |
| Server rule check | the server refuses an order above the agent's cap before it signs an invoice, so no transaction is made | `curl` / SDK: `$1.00 -> refused: policy_blocked (card_cap)` |
| Velocity rule | 6 orders are accepted in one minute, and orders 7, 8 and 9 are refused | `policy_blocked rule=velocity` (repeatable with `AGENT_ORDERS_PER_MINUTE`) |
| Approval gate | an order over the approve-above amount stays `awaiting_approval` and pays only after the approver's signature | order `0x7e170f…8c5`: held, approved by `AGENT_APPROVER`, then [paid](https://explorer-test.qday.info/tx/0x61bd12f570180c1f2876b4309e3da7b1fba156c7922db9576ab8c1f24c5dcc12) |
| Paid access token | a real token unlocks the receipt; four changed characters are refused | `GET /v1/paid/access` → 200, then 401 `invalid_token` |

## What is simulated

- **Card issuer.** `ISSUER=test` returns a fake card. It models a card program
  behind an adapter. No real card exists on Aevum.
- **Vouchers.** `VOUCHER_PROVIDER=mock` returns a fake code.
- **Agent identity.** The agent name is a label plus a wallet address. It is not
  a name on a public registry, because Aevum has none.

Everything else is real: the chain, the token, the escrow, the caps, the
signatures, the settle and the refund transactions.

## Known constraints

- Refunds do not give the daily allowance back. Deliberate: a refund loop must not
  become an unlimited spend path.
- The daily window is rolling from the first payment in the window, not UTC midnight.
- No swap on Aevum, so the agent must hold tUSD8 before it pays.
- Approvals need the approver's own wallet. It is set in `AGENT_APPROVER` (live: the treasury wallet).
  The server refuses an approval signed by the agent's own wallet.

## Roadmap

- Session keys: a scoped key that expires, instead of the agent's main wallet.
- Webhook signing keys per account, instead of one server-wide secret.
- Signed refund receipts, so a seller can prove a refund without the operator key.
- Mainnet: same contract, QDay mainnet stablecoin, treasury behind a multisig.

## Repository

Source: <https://github.com/vi5hnuraj/AXION>. Built for Aevum Builder Challenge #1.

## License

MIT.
