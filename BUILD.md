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
| Website | https://axion402.axion402-web.workers.dev |
| Other | Contract: https://explorer-test.qday.info/address/0xE6e59423B61dEF6a76eB17838B28B0016298d94A |

## Long description (paste in the editor)

```markdown
## What it is

AXION gives an AI agent a capped and refundable budget in tUSD8 on QDay Aevum
(chain 44005). The agent can buy a single-use test card or a voucher from its own
wallet. The owner sets the limits. The server checks them, and the escrow
contract checks the same limits again before it takes the money.

## The problem

Agents can now decide to buy things. The hard part is not the payment. It is
giving an autonomous program money without handing over the wallet.

- A bug or a prompt injection can loop a purchase call.
- The agent pays, the seller never delivers, and the money is gone.
- Nobody can prove what the agent was allowed to buy.

Most agent payment demos hand the agent a key or an API token and hope the prompt
holds. AXION puts the rules in the contract instead.

## How it works

1. The owner creates an agent in the dashboard and sets a per-order cap, a daily
   cap, an approve-above amount and an optional merchant allowlist.
2. The agent enrolls once with a setup code, signed by its own wallet.
3. The agent calls `POST /v1/orders` with a wallet signature. There are no API
   keys.
4. The server runs an ordered policy check. It refuses, holds the order for the
   owner's approver, or answers 402 with an EIP-712 invoice the seller signed,
   valid for five minutes.
5. The agent approves tUSD8 and calls `pay` on the AevumPay escrow. The contract
   checks the agent's status, the caps and the seller signature, then pulls the
   tUSD8 into escrow.
6. The server issues the test card or voucher and calls `settle`. If delivery
   fails, or the owner revokes the agent mid-order, the contract refunds the
   agent on-chain.

## Key features

- Wallet-signature auth: method, path, body hash, timestamp and idempotency key
  are signed. Old signatures are refused.
- Two rule books: server-side policy gate plus on-chain caps. A compromised
  server still cannot pass the caps.
- Policy hash on every verdict: keccak256 of the rules and the result, so a judge
  or buyer can recompute what the server did.
- Approval gate: orders above the limit wait for a second wallet.
- On-chain kill switch: revoke stops payments in the same block.
- Refunds: the seller can refund at any time; the agent can reclaim after 30
  minutes without delivery.
- Webhooks with HMAC signatures and retries (30 s, 5 min, 30 min).
- Paid access: a signed token unlocks a receipt for the on-chain order.
- Agent tools: CLI and MCP server with budget, buy, checkout, status and card
  tools.
- Amounts from $0.02 to $500, so the demo works with faucet-sized funds.

## Tech stack

- Solidity 0.8.28 (Shanghai), Hardhat tests, EIP-712
- TypeScript monorepo: core, backend, SDK, web
- viem for chain reads and writes
- Next.js 16 app on Cloudflare Workers (vinext), D1 for storage
- SQLite for local development
- Tailwind CSS
- Web Crypto HMAC for webhooks and tokens

## Hackathon requirements

- Runs on QDay Aevum testnet, chain 44005, and pays in tUSD8.
- The escrow contract is deployed and verified by real transactions, including a
  reverted payment after a revoke and a reverted payment over the per-order cap.
- Public repo with README, architecture notes, agent guide and tests.
- Demo video: https://youtu.be/XjxlOSDPKdA
- Hosted app: https://axion402.axion402-web.workers.dev

## What is real, and what is simulated

Real on chain 44005: the escrow, the tUSD8 payment, settlement, refunds,
per-order and daily caps, revoke, approvals and the paid access receipt.

Simulated on purpose: the card issuer returns a test card behind an adapter,
because Aevum has no card program. Vouchers return test codes. Agent identity is
a label plus a wallet address, because Aevum has no public name registry. The API
marks this with `test_mode`.

## Proof on chain

- Deploy: https://explorer-test.qday.info/tx/0xc7bb030ef4fec329fe4c1cbf037a1738d532738a89cf15aa6535a06e127ca237
- First pay (0.50 tUSD8): https://explorer-test.qday.info/tx/0x1bcda666d5cd82368acc10e9f13370de409c23dbee134f66e237f8fc269ac397
- Settle: https://explorer-test.qday.info/tx/0xd9c262b7ba7b2410a919c21b55ecac59199af11221eb377d274f7dfb26c84dd2
- Revoke, then blocked payment: https://explorer-test.qday.info/tx/0x6637d6c038f183720d689af322652c2538c80521aea21c24144d43ffd26eaf1d
- Over-cap payment reverted: https://explorer-test.qday.info/tx/0x61587e281ef190b1423ae45018362af06c0adeb2d964d79c25095de567124b67

## Team

Vishnuraj D (@vi5hnuraj) and Aagneye Syam (@aagneye).
```

## Before you submit

The hosted Worker still has no `OPERATOR_PRIVATE_KEY` secret. `/v1/health` shows
`null` for `chain_id`, `escrow`, `usdc` and `operator`, so the hosted app cannot
sign an invoice or settle a payment. Run the five `wrangler secret put` commands
in `README.md`, then redeploy. Make one small order on the hosted app and check
the explorer link before judges test it.
