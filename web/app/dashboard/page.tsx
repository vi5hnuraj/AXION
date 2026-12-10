import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, listAgents } from '@axion402/backend';
import SpendArea from '@/app/components/dashboard/SpendArea';
import { ButtonLink, Card, CardLink, EmptyState, OrderBadge, PageHeader, RankBars, StatCard, StatePill } from '@/app/components/dashboard/ui';
import { accountOrders, agentStatus, overview, shownPhase, spendByDay, usd } from '@/app/lib/dashboard';
import { timeAgo } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard');
  const ctx = await getContext();
  const agents = await listAgents(ctx, user.id);
  const [statuses, orders] = await Promise.all([Promise.all(agents.map((a) => agentStatus(ctx, a))), accountOrders(ctx, agents)]);
  const now = Date.now();
  const ov = overview(orders, now);
  const points = spendByDay(orders, now);
  const active = statuses.filter((s) => s.state === 'ready').length;
  const settingUp = statuses.filter((s) => s.state !== 'ready' && s.state !== 'paused').length;
  const byName = new Map(agents.map((a) => [a.ens_name, a]));
  const labelOf = (name: string) => byName.get(name)?.label ?? name;

  return (
    <>
      <PageHeader
        title="Overview"
        sub={`${user.username} · joined ${timeAgo(user.created_at, now)}`}
        action={<ButtonLink href="/dashboard/agents?new=1">New agent</ButtonLink>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Spend 24h" value={usd(ov.spend24h)} sub={`${ov.delivered24h} card${ov.delivered24h === 1 ? '' : 's'} delivered`} />
        <StatCard label="Spend 7d" value={usd(ov.spend7d)} sub={`${ov.orders7d} order${ov.orders7d === 1 ? '' : 's'}`} />
        <StatCard
          label="Success rate 7d"
          value={ov.successRate7d === null ? '—' : `${(ov.successRate7d * 100).toFixed(1)}%`}
          sub={ov.attempted7d ? `${Math.round((ov.successRate7d ?? 0) * ov.attempted7d)} of ${ov.attempted7d} delivered` : 'no paid orders yet'}
          tone={ov.successRate7d === null ? undefined : ov.successRate7d >= 0.9 ? 'good' : ov.successRate7d < 0.6 ? 'bad' : 'warn'}
        />
        <StatCard label="Active agents" value={active} sub={settingUp ? `${agents.length} total · ${settingUp} setting up` : `${agents.length} total`} />
        <StatCard
          label="In flight"
          value={ov.inFlight}
          sub={ov.awaitingApproval ? `${ov.awaitingApproval} waiting for approval` : 'orders being fulfilled'}
          tone={ov.awaitingApproval ? 'warn' : undefined}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card title="Spend — last 14 days" action={<CardLink href="/dashboard/analytics">View analytics →</CardLink>}>
          <SpendArea points={points} height={230} />
        </Card>

        <Card title="Top agents (7d)" pad={false}>
          {ov.topAgents.length > 0 ? (
            <div className="p-5">
              <RankBars
                rows={ov.topAgents.map((a) => ({
                  key: a.name,
                  label: byName.get(a.name) ? (
                    <Link href={`/dashboard/agents/${byName.get(a.name)!.id}`} className="no-underline hover:text-[#6a49d8]">
                      {labelOf(a.name)}
                    </Link>
                  ) : (
                    a.name
                  ),
                  value: a.usd,
                  display: usd(a.usd),
                }))}
              />
            </div>
          ) : statuses.length > 0 ? (
            <div>
              <ul className="divide-y divide-[#e7e2f3]">
                {statuses.slice(0, 5).map((s) => (
                  <li key={s.agent.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <Link href={`/dashboard/agents/${s.agent.id}`} className="min-w-0 truncate text-[13px] text-[#1b1535] no-underline hover:text-[#6a49d8]">
                      {s.agent.label}
                    </Link>
                    <StatePill state={s.state} />
                  </li>
                ))}
              </ul>
              <p className="border-t border-[#e7e2f3] px-5 py-3 text-[12px] text-[#7d7797]">No spend this week yet. Agents that buy cards are ranked here by spend.</p>
            </div>
          ) : (
            <EmptyState title="No agents yet" action={<ButtonLink href="/dashboard/agents?new=1">Create agent</ButtonLink>}>
              Agents that buy cards are ranked here by what they spent this week.
            </EmptyState>
          )}
        </Card>
      </div>

      <Card className="mt-4" title="Recent activity" pad={false} action={<CardLink href="/dashboard/orders">View all orders →</CardLink>}>
        {orders.length === 0 ? (
          <EmptyState title="No activity yet">Every card your agents ask for shows up here, from quote to delivered card.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="d-table min-w-[680px]">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Agent</th>
                  <th>Shop</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th className="num">When</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, 8).map((o) => (
                  <tr key={o.order_id}>
                    <td>
                      <Link href={`/dashboard/orders?order=${o.order_id}`} className="row-link font-mono text-[12.5px] text-[#3a3453] no-underline">
                        {o.order_id.slice(2, 10)}
                      </Link>
                    </td>
                    <td className="text-[#1b1535]">{labelOf(o.agent)}</td>
                    <td className="text-[#6a6483]">{o.merchant ?? '—'}</td>
                    <td className="num text-[#1b1535]">${o.amount_usd}</td>
                    <td>
                      <OrderBadge phase={shownPhase(o)} />
                    </td>
                    <td className="num text-[12.5px] text-[#6a6483]">{timeAgo(o.created_at, now)}</td>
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
