# DoraHacks Build form — copy for AXION

Use this page while you fill in "Create a new Build" for Aevum Builder Challenge #1.

## Logo

Upload `web/public/axion402-symbol.png` (512 × 512 PNG).

## Name of your Build

```
AXION
```

## Brief description

```
Capped, refundable tUSD8 spending accounts for AI agents. Wallet-signed orders, on-chain escrow, approvals and refunds on QDay Aevum.
```

## Tags

```
AI Agents, Payments, DeFi, Infrastructure, Developer Tools
```

## Team Info

```
Vishnuraj D (@vi5hnuraj) — smart contracts, backend, SDK, web app.
Aagneye Syam (@aagneye) — Windows setup, Cloudflare D1 deploy config, Aevum SDK/CLI cleanup.
```

## Links

| Field | Value |
| --- | --- |
| GitHub Repo | https://github.com/vi5hnuraj/AXION |
| Video | https://youtu.be/XjxlOSDPKdA |
| Website | https://web-opal-eight-65.vercel.app |
| Other | Contract: https://explorer-test.qday.info/address/0xE6e59423B61dEF6a76eB17838B28B0016298d94A |

## Long description (paste in the editor)

```markdown
## The problem we solve

An AI agent can now decide to buy something. The hard part is not the payment.
It is giving an autonomous program money without giving it the wallet.

Three failures happen in real agent deployments:

1. **Runaway spend.** A bug, a retry loop or a prompt injection calls the buy
   tool again and again. The agent keeps paying.
2. **No way back.** The agent pays, the seller never delivers, and the money is
   gone. The agent cannot ask for a refund, and the owner has no lever.
3. **No proof.** After the fact, nobody can show what the agent was allowed to
   buy, which rule allowed it, or who approved it.

Most agent payment demos solve this with a prompt: "never spend more than $20".
A prompt is not a limit. A leaked key or a clever injection ignores it.

## What we built

AXION is a spending account for an agent, with the rules in two places that
cannot be edited by the agent.

**The owner writes the rules once.** Per-order cap, daily cap, approve-above
amount, optional merchant allowlist, velocity limit. They live in the agent row
the owner creates in the dashboard.

**The server refuses early.** Before it signs an invoice, the server runs one
ordered rule list: pause, amount bounds, velocity, per-order cap, daily cap,
merchant allowlist, approval threshold. The first failing rule wins. Anything
missing or unreadable refuses. The verdict is stored with a policy hash.

**The contract refuses again.** The same caps are written on-chain with
`setAgentLimit`. `AevumPay.pay` checks the agent is active, the per-order cap,
the daily cap and the seller's EIP-712 signature before it pulls tUSD8 into
escrow. A compromised server still cannot pass the caps.

**The money waits for delivery.** tUSD8 sits in escrow. The server calls
`settle` only after the card or voucher exists. If delivery fails, or the owner
revokes the agent mid-order, the contract refunds the agent. If the server
disappears, the agent can reclaim its own money after 30 minutes.

**A second wallet approves big orders.** Orders above the approve-above amount
wait for `AGENT_APPROVER`. The server refuses an approval signed by the agent's
own wallet.

**Every decision can be checked.** Each verdict stores a policy hash:
keccak256 of the agent name, wallet, amount, merchant, rule records, orders in
the window and the result. A judge or a buyer can recompute it and see that the
server used the rules it claims.

## How one order runs

1. The owner creates the agent and sets the caps. The same numbers go on-chain.
2. The agent enrolls once with a setup code, signed by its own wallet.
3. The agent calls `POST /v1/orders` with a wallet signature. There are no API
   keys. The signature covers method, path, body hash, timestamp and
   idempotency key, so a replayed or edited request is refused.
4. The server checks the rules and answers **402** with an EIP-712 invoice the
   seller signed, valid for 5 minutes. If the amount is over the approval line,
   the order waits instead.
5. The agent approves tUSD8 and calls `pay`. The contract checks the caps and
   the signature, then moves the money into escrow.
6. The server issues the test card or voucher, then calls `settle`.
7. On failure or revoke, the contract refunds the agent on-chain.

## Why this is not another agent payment demo

- **The limit is enforced twice.** Server rule plus contract rule. The agent
  cannot raise either one.
- **The agent never holds the seller's trust.** Money moves to an escrow
  contract, not to an operator wallet.
- **The agent can recover alone.** A 30-minute reclaim path needs no seller and
  no support ticket.
- **The audit trail is cryptographic.** Policy hash per verdict, plus on-chain
  pay, settle and refund transactions.
- **The failure cases are tested.** 128 unit tests and 16 contract tests cover
  caps, revoke, refunds, approvals, replay, webhooks and the SDK. The explorer
  shows a reverted payment after a revoke and a reverted payment over the cap.

## Evidence on chain 44005

- Escrow deploy:
  https://explorer-test.qday.info/tx/0xc7bb030ef4fec329fe4c1cbf037a1738d532738a89cf15aa6535a06e127ca237
- First pay, 0.50 tUSD8:
  https://explorer-test.qday.info/tx/0x1bcda666d5cd82368acc10e9f13370de409c23dbee134f66e237f8fc269ac397
- Settle:
  https://explorer-test.qday.info/tx/0xd9c262b7ba7b2410a919c21b55ecac59199af11221eb377d274f7dfb26c84dd2
- Revoke, then a blocked payment:
  https://explorer-test.qday.info/tx/0x6637d6c038f183720d689af322652c2538c80521aea21c24144d43ffd26eaf1d
- Over-cap payment reverted:
  https://explorer-test.qday.info/tx/0x61587e281ef190b1423ae45018362af06c0adeb2d964d79c25095de567124b67
- 2-cent order, pay and settle:
  https://explorer-test.qday.info/tx/0xcc224407aae9bb7b7a581e3079dc8046e024ca3abcdd847ae64048950d9ce316

## Concrete numbers

- Order size: $0.02 to $500, never above the agent's caps.
- Invoice validity: 5 minutes. Request clock window: 2 minutes.
- Velocity: 6 orders per minute per agent by default.
- Agent reclaim: 30 minutes after payment without settlement.
- Webhook retries: 30 s, 5 min, 30 min, then abandoned.
- Reconcile job: every 15 minutes.

## What is real, and what is simulated

Real: the escrow, the tUSD8 payment, settlement, refunds, per-order and daily
caps, revoke, approvals, paid access receipts and webhook signatures.

Simulated on purpose: the card issuer returns a test card behind an adapter,
because Aevum has no card program. Vouchers return test codes. Agent identity is
a label plus a wallet address, because Aevum has no public name registry. The API
marks this with `test_mode`. A real issuer plugs into `backend/src/issuer/`
without changing the order flow.

## Tech stack

- Solidity 0.8.28 (Shanghai), Hardhat tests, EIP-712
- TypeScript monorepo: core, backend, SDK, web
- viem for chain reads and writes
- Next.js 16 on Vercel, Turso (libsql) for storage, SQLite locally
- Tailwind CSS
- Web Crypto HMAC for webhooks and paid access tokens

## Hackathon fit

- Runs on QDay Aevum testnet, chain 44005, and pays in tUSD8.
- The escrow is deployed and proven by real transactions, including two
  reverted payments that show the caps working.
- Public repo with README, architecture notes, agent guide, tests and a
  reproducible local demo.
- Live app: https://web-opal-eight-65.vercel.app
- Demo video: https://youtu.be/XjxlOSDPKdA

## Team

Vishnuraj D (@vi5hnuraj) and Aagneye Syam (@aagneye).
```

## Before you submit

The hosted app runs on Vercel with Turso. `/v1/health` shows the chain, escrow
and operator, and `/v1/catalog` reads the hosted database. Keep the Neon password
reset and the YouTube description on your list.
