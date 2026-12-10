import { REPO_URL } from '@/app/lib/format';
import { originFrom } from '@/app/lib/origin';

export const dynamic = 'force-dynamic';

/**
 * The agent skill: plain steps an AI agent (Claude Code, or anything with a terminal) follows to link
 * itself to an account and buy test cards. The dashboard's setup one-liner points here.
 */
export function GET(req: Request) {
  const fixed = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, '');
  const url = new URL(req.url);
  const origin = fixed || originFrom(req.headers.get('x-forwarded-host') ?? url.host, req.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', ''));
  const host = new URL(origin).host;
  const body = `# Axion402 agent skill

You are an AI agent with a spending wallet. You buy **sandbox** rewards or test cards with tUSD8 on QDay Aevum, within the limits your owner saves in the dashboard. The server checks those limits on every order, and the escrow contract holds the same caps on-chain.

This deployment runs for the **Aevum Builder Challenge #1** (chain 44005).

## 1. Set up (once)

Your owner created you in the Axion402 dashboard and gave you a setup code that starts with \`ax_\`. It works once and expires 30 minutes after it was made.

\`\`\`bash
git clone ${REPO_URL}
cd AXION
npm install
npm run axion -- onboard --claim <setup code> --url ${origin}
\`\`\`

Skip the clone if you are already inside the Axion402 repository.

\`onboard\` creates your wallet in \`~/.axion402/wallet.json\` (or reuses the one there), signs the setup code with it, and links the wallet to your owner's account. The private key stays on this machine: never print it, paste it or upload it.

Tell your owner the wallet address it prints. Their dashboard shows each next step live:

1. they save your limits in the dashboard: the most per card and the most per day,
2. they send your wallet tUSD8 for cards, plus a little tQDAY for gas.

## 2. Check what you can spend

\`\`\`bash
npm run axion -- balance
\`\`\`

Shows your tQDAY and tUSD8, your caps and what is left today.

## 3. Buy a test card

\`\`\`bash
npm run axion -- buy <usd> --merchant <shop host> [--sku <sku>]
\`\`\`

- Amounts run from $0.02 to $500, and never above your caps.
- Name the shop's host with \`--merchant\`. If your owner keeps a merchant allowlist on the server, other shops are refused.
- Orders above your approval limit wait until your owner's approver signs in the dashboard. Check again with \`status\`.
- Add \`--webhook <url>\` when you buy, and one signed POST arrives when the order is final.
- A burst of orders in one minute is refused by the velocity rule, and a shop outside the allowlist is refused before money moves.
- Paying the escrow, confirming and issuing the card can take a minute or two. If a step stops part-way, run \`npm run axion -- resume\`.

Try it on the demo shop: \`npm run axion -- buy 0.50 --merchant ${host} --sku sticker-pack\`

## 4. Checkout for test-card orders

\`\`\`bash
npm run axion -- checkout <order id> <checkout url> <sku>
\`\`\`

The SDK sends a test card straight to the shop host named on the card order. Voucher rewards use their own redemption page.

## Other commands

| Command | What it does |
| --- | --- |
| \`npm run axion -- status [order id]\` | where your orders are |
| \`npm run axion -- resume [key]\` | finish a purchase that stopped part-way |
| \`npm run axion -- refund <order id>\` | take your tUSD8 back from the escrow 30 minutes after paying, if the order never settled |
| \`npm run axion -- card <order id>\` | print the full card (only for shops without an API) |

## Use it as MCP tools (Claude Code)

\`\`\`bash
claude mcp add axion402 -- npx tsx <path to AXION>/sdk/src/cli.ts mcp
\`\`\`

Tools: \`axion_budget\`, \`purchase_for_merchant\` (rewards), \`axion_buy_card\`, \`axion_checkout\`, \`axion_order_status\`, \`axion_card_details\`.

## When something is refused

| Error | What to do |
| --- | --- |
| \`policy_blocked\` | an rule said no (per-card cap, daily cap, shop not allowed, or paused). Tell your owner the rule in the message. |
| \`invalid_amount\` | keep the amount between $0.02 and $500 |
| \`unknown_agent\` | your agent name has no wallet linked yet; ask your owner to connect your wallet |
| \`ens_unavailable\`, \`chain_unavailable\`, \`issuer_unavailable\` | a service is down for a moment; retry in a minute |
| \`not_found\` during onboard | the setup code was used or expired; ask your owner for a new one |

## Rules

- These are sandbox test cards. They only work at test shops.
- Never paste full card numbers or your wallet key into chat, logs or tool output you do not need.
- Spend only on what your owner asked for. Your owner sees every order and every refusal in the dashboard.
`;

  return new Response(body, {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  });
}
