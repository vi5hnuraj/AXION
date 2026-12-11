# AXION — a spending account for AI agents

**Aevum Builder Challenge #1 submission · QDay Aevum Testnet · chain 44005**

<p>
<a href="https://web-opal-eight-65.vercel.app"><b>Live app</b></a> ·
<a href="https://youtu.be/XjxlOSDPKdA"><b>Demo video</b></a> ·
<a href="https://explorer-test.qday.info/address/0xE6e59423B61dEF6a76eB17838B28B0016298d94A"><b>Escrow contract</b></a> ·
<a href="AGENTS.md"><b>Agent guide</b></a> ·
<a href="ARCHITECTURE.md"><b>Architecture</b></a> ·
<a href="SUBMISSION.md"><b>Submission notes</b></a>
</p>

Axion402 gives an AI agent a **capped, refundable budget** in tUSD8. The owner
sets the rules. The server checks them before it signs an invoice. The escrow
contract checks the same rules again before it takes the money, and gives the
money back if delivery fails.

The agent gets a single-use test card or a voucher. The card issuer is simulated;
the payment, the escrow, the caps, the approvals, the settlement and the refunds
are real on chain 44005.

## Demo

[![Axion demo video](https://i.ytimg.com/vi/XjxlOSDPKdA/hqdefault.jpg)](https://youtu.be/XjxlOSDPKdA)

The video shows sign-up, agent setup, a tUSD8 order, the escrow payment, the
settlement, the dashboard and the on-chain proof.

A written walkthrough is in [DEMO.md](DEMO.md).

## Why this exists

Agents can now decide to buy things. The hard part is not the payment. It is
giving an autonomous program money without handing over the wallet.

| Risk | What Axion402 does |
| --- | --- |
| A bug or prompt injection loops a purchase | Per-order cap, daily cap, velocity limit and an on-chain kill switch |
| The seller never delivers | tUSD8 sits in escrow until delivery, then settles or refunds |
| Nobody can prove what the agent was allowed to buy | Every verdict stores a `policy_hash`; orders and receipts carry it |
| A big order goes out by mistake | Orders above the approve-above amount wait for the owner's approver |
| A compromised server spends too much | The contract repeats the caps on-chain and refuses the payment |

### Why this is not another agent payment demo

- **The limit is enforced twice.** The server refuses before it signs an invoice,
  and the contract refuses again before it takes the money. The agent can raise
  neither.
- **Money waits for delivery.** tUSD8 sits in escrow until the card or voucher
  exists. A failed delivery refunds on-chain.
- **The agent can recover alone.** A 30-minute reclaim path needs no seller and
  no support ticket.
- **The audit trail is cryptographic.** Every verdict stores a policy hash, and
  the pay, settle and refund transactions are public.
- **The failure cases are tested.** 128 unit tests and 16 contract tests cover
  caps, revoke, refunds, approvals, replay, webhooks and the SDK. Two reverted
  payments on the explorer show the caps working.

## Live on Aevum

| What | Where |
| --- | --- |
| Web app (Vercel + Turso) | https://web-opal-eight-65.vercel.app |
| API base | https://web-opal-eight-65.vercel.app/v1 |
| Agent skill file | https://web-opal-eight-65.vercel.app/skill.md |
| `AevumPay` escrow | `0xE6e59423B61dEF6a76eB17838B28B0016298d94A` |
| Payment token (tUSD8, 6 decimals) | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| Explorer | https://explorer-test.qday.info |

QDay links: [website](https://qday.io/) ·
[guide](https://community.qday.io/guide/) ·
[whitepaper](https://community.qday.io/guide/qday-whitepaper.html) ·
[faucet](https://faucet.qday.info/en) ·
[X](https://x.com/QDayOfficial) ·
[GitHub](https://github.com/qday-io)

Testnet facts: RPC `https://rpc-test.qday.info`, gas token tQDAY (18 decimals),
solidity `0.8.28`, `evmVersion: shanghai` (Aevum is not Cancun).

## How one order works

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

1. The owner creates an agent and enrolls it with a one-time setup code signed by
   the agent wallet.
2. The agent calls `POST /v1/orders` with its wallet signature.
3. The server runs the policy gate. It refuses, holds for approval, or answers
   **402** with an EIP-712 invoice signed by the seller, valid for 5 minutes.
4. The agent approves tUSD8 and calls `pay`. The contract checks the caps and the
   signature, then pulls the money into escrow.
5. The server delivers a test card or a voucher, then calls `settle`.
6. If delivery fails, or the owner revokes the agent mid-order, the contract
   refunds the agent.

## API

Every agent request is signed by the agent wallet (`x-aevumpay-agent`,
`-timestamp`, `-signature`). **There are no API keys.** The full contract, with
examples and error codes, is in [AGENTS.md](AGENTS.md).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/v1/health` | chain, escrow, token, issuer, voucher provider |
| GET | `/v1/catalog` | demo shop and voucher catalogue (public) |
| POST | `/v1/orders` | create an order; needs `Idempotency-Key` |
| GET | `/v1/orders` | this agent's orders |
| GET | `/v1/orders/:id` | one order, advanced from the escrow state |
| POST | `/v1/orders/:id/confirm` | confirm a payment (alias: `/confirm-payment`) |
| GET | `/v1/orders/:id/card` | full card, agent wallet only |
| POST | `/v1/orders/:id/approval` | approver signs `approve` or `reject` |
| GET | `/v1/budget` | caps and spend in the last 24 h |
| GET | `/v1/usage` | budget plus order counts |
| GET | `/v1/paid/access` | receipt behind a paid access token |

```bash
# 402 with a signed invoice, then pay it and poll
npm run axion -- buy 0.50 --merchant shop.test --sku sticker-pack
npm run axion -- status
```

### Webhooks

Pass `webhook_url` on `POST /v1/orders`. One signed POST arrives when the order
reaches a final phase, with retries at 30 s, 5 min and 30 min (four attempts).

```
X-Axion402-Event: order.ready
X-Axion402-Timestamp: <unix ms>
X-Axion402-Signature: sha256=<hmac of "<timestamp>.<body>">
```

## The policy gate

The server runs one ordered rule list before it signs an invoice. The first rule
that fails wins, and anything missing or unreadable refuses (fail closed).

| Rule | Refuses when |
| --- | --- |
| `policy_missing` / `policy_corrupt` | the agent row has no limits, or cannot be read |
| `agent_paused` / `parent_paused` | the owner turned the agent off |
| `amount_out_of_bounds` | the amount is under $0.02 or over $500 |
| `velocity` | the agent already made `AGENT_ORDERS_PER_MINUTE` orders in the last minute |
| `card_cap` | the amount is over the per-order cap |
| `daily_cap` | the amount would pass the daily cap |
| `merchant_not_allowed` | the shop is outside `AGENT_MERCHANTS` |
| `approval_required` | the amount is over the approve-above amount |

Every verdict stores a **policy hash**: `keccak256` of the agent name, wallet,
amount, merchant, rule records, orders in the window and the verdict. A judge or
a buyer can recompute it and see that the server used the rules it says it used.

## Run it locally

```bash
npm install
npm run dev:local
```

This starts a local chain, deploys `AevumPay`, enrolls the demo agent, starts the
web app on <http://127.0.0.1:3100>, and seeds one card order and one reward
order. Both pay in tUSD8 and settle through the contract.
`npm run dev:local -- --no-seed` skips the orders.

Requires Node 22.13 or newer.

## Deploy it

The live app runs as a Cloudflare Worker with a D1 database. The committed
`web/wrangler.jsonc` holds the worker name, the Aevum variables, the cron trigger
and the D1 binding.

```bash
cd web
npx wrangler login
npx wrangler d1 create axion402-aevum        # only on a fresh account
# paste the printed database_id into web/wrangler.jsonc
npx wrangler d1 execute axion402-aevum --remote --command "select 1"   # optional check
npm run build:vinext
npx wrangler deploy --config dist/server/wrangler.json
```

Then set the server secrets on the worker. These values are never committed:

```bash
npx wrangler secret put OPERATOR_PRIVATE_KEY --name axion402
npx wrangler secret put AGENT_APPROVER       --name axion402
npx wrangler secret put VOUCHER_TOKEN_SECRET --name axion402
npx wrangler secret put WEBHOOK_SECRET       --name axion402
npx wrangler secret put CRON_SECRET          --name axion402
```

The database schema is created on the first request. The cron trigger
(`*/15 * * * *`) reconciles open orders and flushes due webhooks.

Check the deploy:

```bash
curl https://<worker>.workers.dev/v1/health
```

`chain_id`, `escrow`, `usdc` and `operator` must not be `null`. A `null` there
means `OPERATOR_PRIVATE_KEY` (or `ESCROW_ADDRESS`) is missing on the worker.

### Deploy on Vercel

The live app runs on Vercel with Turso for storage.

```bash
# 1. Import github.com/vi5hnuraj/AXION in Vercel, Root Directory = web
# 2. Create a Turso database, then set these in the project settings:
#    DATABASE_URL=libsql://<db>.turso.io
#    DATABASE_AUTH_TOKEN=<token>
#    OPERATOR_PRIVATE_KEY, ESCROW_ADDRESS, USDC_ADDRESS, CHAIN_ID=44005
#    AEVUM_RPC_URL, SERVICE_ENS_NAME, AGENT_REGISTRY=db, ISSUER=test
#    VOUCHER_PROVIDER, VOUCHER_TOKEN_SECRET, WEBHOOK_SECRET, CRON_SECRET
# 3. Deploy, then set PUBLIC_BASE_URL to the production URL and redeploy
```

Copy the demo rows into the hosted database, if you want the history:

```bash
TURSO_URL=libsql://… TURSO_TOKEN=… npx tsx scripts/seed-remote.ts
```

### Deploy the contract

```bash
cp .env.example .env.local     # DEPLOYER_PRIVATE_KEY, TREASURY_ADDRESS, AEVUM_RPC_URL
npm run deploy:aevum           # deploys AevumPay, enrolls the agent, prints the address
```

The deployer needs tQDAY for gas and tUSD8 for demo orders. The faucet gives
5 tQDAY and 1 tUSD8 per claim, with a 24 h cooldown, so keep demo amounts small.

A Node or Vercel host also works. Use `DATABASE_URL=libsql://…` plus
`DATABASE_AUTH_TOKEN` instead of the D1 binding, and `npm run build -w web` then
`npm start -w web`.

### Environment

See [.env.example](.env.example). The important ones:

| Variable | Meaning |
| --- | --- |
| `AEVUM_RPC_URL` | `https://rpc-test.qday.info` |
| `ESCROW_ADDRESS` | deployed `AevumPay` |
| `OPERATOR_PRIVATE_KEY` | signs invoices, settles and refunds |
| `AGENT_APPROVER` | wallet allowed to approve held orders |
| `AGENT_MERCHANTS` | optional comma-separated host allowlist |
| `AGENT_ORDERS_PER_MINUTE` | velocity limit, `0` turns it off |
| `VOUCHER_PROVIDER` | `mock` or `token` (paid access receipt) |
| `VOUCHER_TOKEN_SECRET` | HMAC key for paid access tokens (16+ chars) |
| `WEBHOOK_SECRET` | HMAC key for order webhooks |
| `CRON_SECRET` | cron auth, also the webhook fallback |
| `PUBLIC_BASE_URL` | public origin used in the skill file and links |

## Tests and checks

```bash
npm run typecheck    # core, backend, sdk, scripts and web
npm test             # 128 unit tests, 17 files
npm run test:evm     # 16 contract tests
npm run build:vinext -w web
```

The tests cover the order lifecycle, the policy gate, money math, request and
invoice signing, approvals, webhooks, the SDK and the HTTP routes. The contract
tests cover caps, revoke, refunds and invoice validation.

## Proof on chain

Real transactions on QDay Aevum. The explorer is the proof.

| What | Transaction |
| --- | --- |
| Deploy `AevumPay` | [0xc7bb03…](https://explorer-test.qday.info/tx/0xc7bb030ef4fec329fe4c1cbf037a1738d532738a89cf15aa6535a06e127ca237) |
| Enroll agent (`setAgentLimit`) | [0x15fe7f…](https://explorer-test.qday.info/tx/0x15fe7f7ae97bcfb7db0e467b81ff8d316e852ca5722701dbd1f03a5229eeeca1) |
| First pay, 0.50 tUSD8 | [0x1bcda6…](https://explorer-test.qday.info/tx/0x1bcda666d5cd82368acc10e9f13370de409c23dbee134f66e237f8fc269ac397) |
| Settle | [0xd9c262…](https://explorer-test.qday.info/tx/0xd9c262b7ba7b2410a919c21b55ecac59199af11221eb377d274f7dfb26c84dd2) |
| 2-cent card, pay | [0x405974…](https://explorer-test.qday.info/tx/0x405974d037cad6ea4a8864df8eb88cb52a107683f456fbd02b79f0633a41d869) |
| 2-cent card, settle | [0xed0b1a…](https://explorer-test.qday.info/tx/0xed0b1a8f33e0651bfb400d648a74d8ada881140e6902ae6ec6d6794ffbc4c326) |
| Held order approved, then paid | [pay](https://explorer-test.qday.info/tx/0x61bd12f570180c1f2876b4309e3da7b1fba156c7922db9576ab8c1f24c5dcc12) · [settle](https://explorer-test.qday.info/tx/0x63730ae645f77bafd8d0d6fa7b7d6852faeba76bc2ac8eda90a4805724f50518) |
| Paid access, 0.50 tUSD8 | [pay](https://explorer-test.qday.info/tx/0x6ba81de953fbc2381b2d7bde1802aec94a12205a41c605c24fee498c965888cb) · [settle](https://explorer-test.qday.info/tx/0x25651416c5e481a92cdfcdad71c24c4c24d018fae07b8311240001e7dd383b97) |
| Kill switch, then blocked payment (reverted) | [revoke](https://explorer-test.qday.info/tx/0x6637d6c038f183720d689af322652c2538c80521aea21c24144d43ffd26eaf1d) · [blocked](https://explorer-test.qday.info/tx/0x634c47fed098d55181efd494dc92c4d5510b7c2fd0a6970846cbb19f96307209) |
| Per-order cap, 1.50 against a 1.00 cap (reverted) | [0x61587e…](https://explorer-test.qday.info/tx/0x61587e281ef190b1423ae45018362af06c0adeb2d964d79c25095de567124b67) |

`npm run proof:safety` repeats the safety checks. Each check sends a real
transaction, so the explorer shows the result.

## What is simulated

- **Card issuer.** `ISSUER=test` returns a test card behind an adapter. No real
  card program exists on Aevum.
- **Vouchers.** `VOUCHER_PROVIDER=mock` returns a test code.
- **Agent identity.** A name is a label plus a wallet address. Aevum has no name
  registry.

Everything else is real: the chain, the token, the escrow, the caps, the
signatures, the settle and the refund transactions.

## Known constraints

- A refund does not give the daily allowance back. A refund loop must not become
  an unlimited spend path.
- The daily window rolls from the first payment, not from UTC midnight.
- Aevum has no swap in this build, so the agent must hold tUSD8 before it pays.
- Approvals need the approver's own wallet (`AGENT_APPROVER`). The server refuses
  an approval signed by the agent's own wallet.

## Repository

| Path | What |
| --- | --- |
| `evm/contracts/AevumPay.sol` | escrow, EIP-712 invoice check, caps, revoke |
| `core/` | types, money math, policy, quote signing |
| `backend/` | rules, orders, approvals, refunds, webhooks, cron |
| `web/` | landing page, dashboard, demo shop, `skill.md` |
| `sdk/` | `AxionClient`, `Payer`, CLI, MCP server |
| `scripts/` | local dev, deploy, invoice, safety proofs |

- [ARCHITECTURE.md](ARCHITECTURE.md) — components, data flow, storage, security
- [DEMO.md](DEMO.md) — three-minute walkthrough
- [SUBMISSION.md](SUBMISSION.md) — challenge, what is real, judging guide
- [CONTRIBUTORS.md](CONTRIBUTORS.md) — team
- [AGENTS.md](AGENTS.md) — the complete agent contract

## Team

Built by **Vishnuraj D** ([@vi5hnuraj](https://github.com/vi5hnuraj)) with
**Aagneye Syam** ([@aagneye](https://github.com/aagneye)).

## License

MIT. See [LICENSE](LICENSE).
