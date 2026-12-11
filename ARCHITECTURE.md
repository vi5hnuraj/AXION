# Architecture

AXION is a monorepo with five parts: the escrow contract, the shared core, the
server, the web app and the agent SDK. The contract is the source of truth for
money. The server is the source of truth for rules.

```
Agent (wallet + CLI/MCP)
   │  signed request
   ▼
Web app (Next on Cloudflare Worker) ──► Backend router ──► Order service
   │                                     │                    │
   │  dashboard, demo shop, skill.md     │  auth, policy      │  viem
   ▼                                     ▼                    ▼
D1 / SQLite (orders, agents,           core (types,     AevumPay on chain 44005
decisions, webhooks, sessions)         money, policy,   escrow + tUSD8
                                       signing)
```

## Components

### `evm/contracts/AevumPay.sol`

The escrow. It holds no logic about shops, cards or the web. It knows agents and
money.

- `setAgentLimit(agent, perOrder, daily)` — the operator writes the caps. It also
  enrolls the agent as active.
- `pay(invoiceId, amount, expiry, signature)` — an active agent pays. The
  contract checks the seller's EIP-712 signature over
  `(invoiceId, agent, amount, expiry)`, the per-order cap, the daily cap, and that
  the invoice was not paid before. Then it pulls tUSD8 into escrow and emits
  `Paid`.
- `settle(invoiceId)` — the operator sends the money to the treasury. Only for a
  paid invoice.
- `refundBySeller(invoiceId)` — the seller can refund at any time.
- `refund(invoiceId)` — the agent can refund itself after 30 minutes without a
  settlement.
- `revokeAgent(agent)` / `restoreAgent(agent)` — the kill switch. A revoked agent
  cannot pay (`AgentNotAllowed`).
- `setOperator(address)` — moves the server key.

The daily window rolls from the first payment in the window. A refund does not
give the daily allowance back.

### `core/`

Pure TypeScript shared by the server, the SDK and the web app.

| File | Purpose |
| --- | --- |
| `constants.ts` | chain, token, limits ($0.02 to $500), phases |
| `money.ts` | integer cents and tUSD8 base units, no floats |
| `phases.ts` | the order state machine and terminal phases |
| `api.ts` | request and response schemas (zod) |
| `errors.ts` | stable error codes |
| `signing.ts` | request message, EIP-712 invoice digest, approval message |
| `policy.ts` | the ordered rule list and the policy hash |
| `catalog.ts` | demo shop and voucher catalogue |

### `backend/`

Transport-agnostic. The router takes a `Request` and returns a `Response`; the
web app mounts it, so the same code runs on Node, Vercel and Cloudflare Workers.

| File | Purpose |
| --- | --- |
| `router.ts` | the `/v1` routes and error mapping |
| `auth.ts` | wallet-signature auth, timestamp window, replay table |
| `orders.ts` | create, confirm, approve, deliver, settle, refund, reconcile |
| `agent-registry.ts` | reads agent rules from the `agents` table |
| `chain.ts` | viem client: pay verification, settle, refund, limits |
| `webhooks.ts` | signed delivery with backoff and a due queue |
| `issuer/` | card adapter; `test` is the only implementation |
| `vouchers/` | mock code and paid access token providers |
| `db.ts` | schema, migrations, D1 and SQLite drivers |
| `config.ts` | environment validation |

### `web/`

Next.js App Router on Cloudflare Workers through vinext, with D1 for storage.
Server components read the backend context directly; the browser talks to
`/api/*` route handlers and the `/v1` proxy.

Pages: landing, agents, agent detail, demo shop, signup/login, dashboard
(overview, agents, orders, approvals, analytics, settings) and `skill.md`.

### `sdk/`

`AxionClient` signs requests, `Payer` pays the escrow with viem, and the CLI adds
`onboard`, `buy`, `status`, `resume`, `refund`, `card` and `mcp`. The MCP server
exposes five tools to Claude Code and other hosts.

## Order lifecycle

```
POST /v1/orders
   │
   ├─ policy gate refuses  ─────────────► 403 policy_blocked (no money moves)
   ├─ above approve-above  ──► awaiting_approval ──► approver signs
   │                                   │ reject ──► rejected
   │                                   ▼ approve
   └──────────────────────────────► awaiting_payment (402 + signed invoice)
                                       │ pay() on chain
                                       ▼
                                     paid
                                       │ deliver card or voucher
                                       ▼
                                    ready ──► settle()
                                       │ failure or revoke
                                       ▼
                                    failed ──► refunded
```

`GET /v1/orders/:id` advances the order from the escrow state, so a lost request
does not lose an order. The cron job reconciles open orders every 15 minutes.

## Storage

SQLite: a local file in development (`web/.data/axion.db`), D1 on Cloudflare, or
libsql/Turso on other hosts. The schema is created on the first request.

| Table | Holds |
| --- | --- |
| `orders` | order row, phase, amounts, payload, transaction hashes |
| `decisions` | every policy verdict with its hash |
| `agents` | agent name, wallet, caps, approve-above, merchant list, claim hash |
| `used_signatures` | request signatures already seen (replay guard) |
| `leases` | short locks, so two workers do not settle twice |
| `webhook_deliveries` | due queue, attempts, status |
| `test_cards` | issued card numbers (sealed at rest) |
| `shop_receipts` | demo shop receipts |
| `users`, `sessions`, `login_failures` | website login only, not agent auth |

## Security model

1. **No shared secrets for agents.** Each request is signed by the agent wallet
   over method, path, timestamp, idempotency key and the body hash. The server
   recovers the signer and matches it to the enrolled wallet. Old or reused
   signatures are refused.
2. **Two rule books.** The server refuses early, before an invoice exists. The
   contract refuses again, so a compromised backend still cannot pass the caps.
3. **Escrow, not a hot wallet.** Money moves to the contract, not to an operator
   address. It leaves only on `settle` or `refund`.
4. **Approvals need a second wallet.** `AGENT_APPROVER` signs the approval; the
   agent's own signature is refused.
5. **Fail closed.** A missing or unreadable rule refuses the order.
6. **Webhooks.** HMAC over `timestamp.body`, private hosts refused by default.
7. **Secrets stay out of git.** `.env*` and `*.db` are ignored; keys live in
   Wrangler secrets or the host environment.

## Deployment shape

```
Cloudflare
  Worker "axion402"          ← Next app + /v1 + cron */15
    ├─ D1 "axion402-aevum"   ← SQLite schema
    ├─ secrets               ← operator key, approver, HMAC keys
    └─ public URL            ← PUBLIC_BASE_URL, used by skill.md

QDay Aevum 44005
  AevumPay 0xE6e5…d94A      ← escrow, caps, revoke
  tUSD8    0x4565…3483      ← payment token
```

A Node or Vercel host uses the same code with `DATABASE_URL=libsql://…` and
`DATABASE_AUTH_TOKEN` instead of the D1 binding.

## Gaps and next steps

- A real card issuer plugs in at `backend/src/issuer/`; the order flow does not
  change.
- Session keys would replace the agent's main wallet with a scoped, expiring key.
- Per-account webhook keys would replace the single server-wide secret.
- The treasury should sit behind a multisig before mainnet.
