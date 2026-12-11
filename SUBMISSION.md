# Submission: AXION — Aevum Builder Challenge #1

This file is the short, machine-readable summary of the project. Judges and AI
reviewers can read this first, then follow the links.

## Facts

| Field | Value |
| --- | --- |
| Project | AXION (Axion402) |
| Hackathon | Aevum Builder Challenge #1 |
| Network | QDay Aevum Testnet, chain 44005 |
| Token | tUSD8, 6 decimals |
| Category | Payments and agent infrastructure |
| Team | Vishnuraj D ([@vi5hnuraj](https://github.com/vi5hnuraj)), Aagneye Syam ([@aagneye](https://github.com/aagneye)) |
| Repo | https://github.com/vi5hnuraj/AXION |
| Live app | https://axion402.axion402-web.workers.dev |
| Demo video | https://youtu.be/XjxlOSDPKdA |
| Contract | `0xE6e59423B61dEF6a76eB17838B28B0016298d94A` |
| Explorer | https://explorer-test.qday.info |
| License | MIT |

## One paragraph

AXION gives an AI agent a capped and refundable tUSD8 budget. The owner sets a
per-order cap, a daily cap, an approval threshold and a merchant allowlist. The
server checks these rules before it signs an EIP-712 invoice. The `AevumPay`
escrow contract checks the same caps before it takes the money, holds the money
until delivery, and refunds it if delivery fails. Agents use a wallet signature,
a CLI and MCP tools. There are no API keys.

## What is real on chain 44005

- `AevumPay` escrow deployment and agent enrollment (`setAgentLimit`).
- tUSD8 payments through `pay(orderId, amount, expiry, signature)`.
- Settlement to the treasury and refunds to the agent.
- Per-order cap and daily cap enforcement in the contract.
- Kill switch (`revokeAgent`) and the reverted payment that follows it.
- Paid access receipts, where a signed token unlocks the on-chain receipt.

## What is simulated, and why

- The card issuer (`ISSUER=test`) returns a test card behind an adapter, because
  no card program exists on Aevum.
- Vouchers use a test code provider.
- Agent identity is a label plus a wallet address, because Aevum has no public
  name registry.

The simulation is labelled on the site and in the API response (`test_mode`).

## How to check it in three minutes

1. Open the live app and read the "This deployment" section: chain, escrow and
   token come from the running server.
2. Open [AGENTS.md](AGENTS.md) and read the order flow.
3. Open the escrow address in the explorer and look at the pay, settle, refund
   and reverted transactions in the proof table in [README.md](README.md).
4. Run the checks: `npm test`, `npm run test:evm`, `npm run typecheck`.
5. Open `web/app/skill.md/route.ts` and the live `/skill.md` to see how an agent
   onboards itself.

## Repo guide

| Want to see | File |
| --- | --- |
| Contract and its tests | `evm/contracts/AevumPay.sol`, `evm/test/AevumPay.ts` |
| Policy gate | `backend/src/orders.ts`, `core/src/policy.ts` |
| Wallet auth | `backend/src/auth.ts`, `core/src/signing.ts` |
| Webhooks and retries | `backend/src/webhooks.ts` |
| Agent SDK, CLI, MCP | `sdk/src/` |
| Dashboard and site | `web/app/` |
| Cloudflare deploy | `web/wrangler.jsonc`, `web/cloudflare/worker.ts` |
| Agent instructions | `AGENTS.md`, `web/app/skill.md/route.ts` |

## Deep links

- Architecture: [ARCHITECTURE.md](ARCHITECTURE.md)
- Demo walkthrough: [DEMO.md](DEMO.md)
- Agent contract: [AGENTS.md](AGENTS.md)
- AI-readable site summary: https://axion402.axion402-web.workers.dev/llms.txt
