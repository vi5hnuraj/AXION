import Link from 'next/link';
import { redirect } from 'next/navigation';
import { MAX_ORDER_CENTS, MIN_ORDER_CENTS, SHOP_PRODUCTS, formatUsd } from '@axion402/core';
import { getContext, listAgents } from '@axion402/backend';
import CopyButton from '@/app/components/dashboard/CopyButton';
import Icon from '@/app/components/dashboard/Icon';
import { Badge, Card, EmptyState, PageHeader } from '@/app/components/dashboard/ui';
import { accountOrders, usd } from '@/app/lib/dashboard';
import { issuerName, timeAgo } from '@/app/lib/format';
import { siteOrigin } from '@/app/lib/origin';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

function Tile({ mark, name, meta, badge, children }: { mark: string; name: string; meta: string; badge: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="d-card flex flex-col p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#e1dbf0] bg-[#f7f5fc] font-mono text-[12px] font-semibold text-[#3a3453]">{mark}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium text-[#1b1535]">{name}</p>
          <p className="mt-0.5 font-mono text-[11.5px] text-[#7d7797]">{meta}</p>
        </div>
        {badge}
      </div>
      {children}
    </div>
  );
}

export default async function MerchantsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/merchants');
  const ctx = await getContext();
  const agents = await listAgents(ctx, user.id);
  const orders = await accountOrders(ctx, agents, 500);
  const origin = await siteOrigin();
  const shopHost = new URL(origin).host;
  const now = Date.now();

  const shops = new Map<string, { orders: number; cards: number; usd: number; last: number }>();
  for (const o of orders) {
    const host = o.merchant ?? 'No shop named';
    const s = shops.get(host) ?? { orders: 0, cards: 0, usd: 0, last: 0 };
    s.orders += 1;
    if (o.phase === 'ready') {
      s.cards += 1;
      s.usd += Number(o.amount_usd);
    }
    s.last = Math.max(s.last, o.created_at);
    shops.set(host, s);
  }
  const shopRows = [...shops.entries()].sort((a, b) => b[1].usd - a[1].usd || b[1].last - a[1].last);
  const allowCommand = `AGENT_MERCHANTS=${shopHost}   # in .env.local, then restart the server`;

  return (
    <>
      <PageHeader title="Merchants" sub="Test cards, sandbox rewards, and the merchants named on your agents’ orders." />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ctx.vouchers.name === 'token' && (
          <Tile mark="PA" name="Paid access" meta="signed token · one read per payment" badge={<Badge tone="green">Enabled</Badge>}>
            <p className="mt-4 text-[13px] leading-relaxed text-[#6a6483]">
              The agent pays tUSD8 for a paid-access order and receives an \`axp_…\` token. The token unlocks a receipt at the gated endpoint, and a changed token is refused.
            </p>
            <Link href="/dashboard/orders" className="d-btn-ghost mt-4 w-full">View paid orders</Link>
          </Tile>
        )}
        <Tile
          mark="VT"
          name="Visa test card"
          meta={`USD · ${issuerName(ctx.issuer.name)}`}
          badge={<Badge tone={ctx.issuer.testMode ? 'green' : 'yellow'}>{ctx.issuer.testMode ? 'Enabled' : 'Live'}</Badge>}
        >
          <p className="mt-4 text-[13px] leading-relaxed text-[#6a6483]">
            A virtual card issued after the agent’s tUSD8 lands in the escrow. If the card cannot be issued, the escrow refunds the agent.
          </p>
          <div className="mt-auto border-t border-[#e7e2f3] pt-4">
            <p className="d-label !text-[10.5px]">Range</p>
            <p className="mt-1.5 font-mono text-[15px] font-semibold text-[#1b1535]">
              ${formatUsd(MIN_ORDER_CENTS)}–${formatUsd(MAX_ORDER_CENTS).replace(/\.00$/, '')}
            </p>
            <p className="mt-1 text-[11.5px] text-[#8d87a8]">per card, and never above the agent’s caps</p>
          </div>
        </Tile>

        <Tile mark="DS" name="Axion demo shop" meta={`${shopHost} · /demo-store`} badge={<Badge tone="green">Accepting test cards</Badge>}>
          <ul className="mt-4 divide-y divide-[#e7e2f3] text-[13px]">
            {SHOP_PRODUCTS.map((p) => (
              <li key={p.sku} className="flex items-center justify-between gap-3 py-2">
                <span className="text-[#3a3453]">{p.name}</span>
                <span className="font-mono text-[12.5px] text-[#1b1535]">${formatUsd(p.priceCents)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-4">
            <Link href="/demo-store" className="d-btn-ghost w-full">
              Open the demo shop
              <Icon name="arrow" className="h-3.5 w-3.5" />
            </Link>
          </div>
        </Tile>

        <div className="flex flex-col rounded-[10px] border border-dashed border-[#e1dbf0] p-5">
          <p className="text-[14px] font-medium text-[#1b1535]">Keep cards to shops you trust</p>
          <p className="mt-2 text-[13px] leading-relaxed text-[#6a6483]">
            Add a merchant list in <span className="font-mono text-[#3a3453]">AGENT_MERCHANTS</span> and an agent’s cards only go to those checkout hosts. Orders for any
            other shop are refused before money moves.
          </p>
          <div className="d-code relative mt-4 p-3 pr-20">
            <p className="text-[12px] [overflow-wrap:anywhere]">{allowCommand}</p>
            <div className="absolute right-2 top-2">
              <CopyButton value={allowCommand} />
            </div>
          </div>
        </div>
      </div>

      <Card className="mt-4" title="Merchants on agent orders" pad={false}>
        {shopRows.length === 0 ? (
          <EmptyState title="No merchants yet">When an agent orders a card or reward for a merchant, the order appears here.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="d-table min-w-[640px]">
              <thead>
                <tr>
                  <th>Shop</th>
                  <th className="num">Orders</th>
                  <th className="num">Orders delivered</th>
                  <th className="num">Spent</th>
                  <th className="num">Last order</th>
                </tr>
              </thead>
              <tbody>
                {shopRows.map(([host, s]) => (
                  <tr key={host}>
                    <td className="font-mono text-[12.5px] text-[#1b1535]">{host}</td>
                    <td className="num text-[#3a3453]">{s.orders}</td>
                    <td className="num text-[#3a3453]">{s.cards}</td>
                    <td className="num text-[#1b1535]">{usd(s.usd)}</td>
                    <td className="num text-[12.5px] text-[#6a6483]">{timeAgo(s.last, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
