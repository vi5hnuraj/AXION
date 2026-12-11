# Demo guide

The three-minute video is here: <https://youtu.be/XjxlOSDPKdA>.

This page is the written version, so a judge can repeat every step. All amounts
are small because the tUSD8 faucet gives 1 tUSD8 per claim.

## 0. What you need

- Node 22.13 or newer
- A browser
- For the hosted app: nothing else
- For a fresh order: a wallet with a little tQDAY for gas and tUSD8 to pay

## 1. The hosted app (about 40 seconds)

1. Open <https://axion402.axion402-web.workers.dev>.
2. Read the "This deployment" section. Chain, escrow and token come from the
   running server, not from a static page.
3. Open <https://axion402.axion402-web.workers.dev/v1/health>. It shows the
   service name, the issuer and the voucher provider.

## 2. Local, one command (about 40 seconds)

```bash
git clone https://github.com/vi5hnuraj/AXION
cd AXION
npm install
npm run dev:local
```

This starts a local chain, deploys `AevumPay`, enrolls the demo agent, starts the
site on <http://127.0.0.1:3100> and seeds two paid orders.

## 3. Create an agent (about 30 seconds)

1. Sign up at `/signup`.
2. Open **Dashboard → Agents → New agent**.
3. Give it a name, a wallet address, a per-order cap, a daily cap and an
   approve-above amount.
4. Copy the one-time setup code. It starts with `ax_` and expires in 30 minutes.

The same numbers are written to the contract with `setAgentLimit`, so the agent
cannot raise them.

## 4. Buy something (about 45 seconds)

```bash
npm run axion -- onboard --claim <setup code> --url http://127.0.0.1:3100
npm run axion -- balance
npm run axion -- buy 0.50 --merchant shop.test --sku sticker-pack
npm run axion -- status
```

What happens:

- `buy` sends a signed request and gets **402** with a signed invoice.
- The CLI approves tUSD8 and calls `pay`. tUSD8 moves into escrow.
- The server issues the card, then settles. `status` shows `ready`.

Then show the money on chain: open the pay and settle links from the order view
in the explorer.

## 5. Show the guard rails (about 30 seconds)

```bash
# over the per-order cap: refused before any transaction
npm run axion -- buy 1.50 --merchant shop.test --sku field-notebook

# a shop outside the allowlist: refused
npm run axion -- buy 0.50 --merchant evil.example
```

Raise the amount above the approve-above limit and the order waits in
**Dashboard → Approvals**. Sign it with the approver wallet and it pays.

## 6. Show a refund (optional)

If a delivery fails, or the owner revokes the agent after payment, the contract
refunds the agent. The order shows `refunded` with the refund transaction.

## What to point at

- The order view: phase, policy verdict, policy hash, pay and settle links.
- The approvals page: the held order and the approver signature.
- The explorer: real tUSD8 transfers and a reverted payment after a revoke.
- The code: `backend/src/orders.ts` for the rules, `evm/contracts/AevumPay.sol`
  for the money.

## Common problems

| Problem | Fix |
| --- | --- |
| `unknown_agent` | the wallet is not linked; make a new setup code |
| `chain_unavailable` | the RPC is down or the operator key is missing |
| no tUSD8 | claim from <https://faucet.qday.info/en> |
| no tQDAY for gas | claim from the same faucet |
| `policy_blocked` | read the rule in the message; it is one of the caps, the allowlist, the velocity limit or a pause |
