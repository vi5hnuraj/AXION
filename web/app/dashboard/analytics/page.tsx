import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, listAgents } from '@axion402/backend';
import SpendArea from '@/app/components/dashboard/SpendArea';
import { Card, EmptyState, FilterChips, PageHeader, RankBars, SegmentBar, StatCard } from '@/app/components/dashboard/ui';
import { RULE_LABEL, accountDecisions, accountOrders, analytics, usd } from '@/app/lib/dashboard';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

type Search = { searchParams: Promise<{ range?: string }> };

const RANGES = [7, 14, 30, 90];

export default async function AnalyticsPage({ searchParams }: Search) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/analytics');
  const { range = '30' } = await searchParams;
  const days = RANGES.includes(Number(range)) ? Number(range) : 30;
  const ctx = await getContext();
  const agents = await listAgents(ctx, user.id);
  const [orders, decisions] = await Promise.all([accountOrders(ctx, agents, 500), accountDecisions(ctx, agents, 500)]);
  const a = analytics(orders, decisions, Date.now(), days);
  const byName = new Map(agents.map((x) => [x.ens_name, x]));

  return (
    <>
      <PageHeader title="Analytics" sub={`Spend and outcomes across your ${agents.length} agent${agents.length === 1 ? '' : 's'}, last ${days} days.`} />

      <div className="mb-4">
        <FilterChips
          base="/dashboard/analytics"
          param="range"
          current={days === 30 ? 'all' : String(days)}
          options={RANGES.map((d) => ({ value: d === 30 ? 'all' : String(d), label: `Last ${d} days` }))}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label={`Spend ${days}d`} value={usd(a.spend)} sub={`${a.delivered} card${a.delivered === 1 ? '' : 's'} delivered`} />
        <StatCard label="Orders" value={a.orders} sub={`${a.outcomes.in_flight} still in flight`} />
        <StatCard label="Average card" value={a.avgCard === null ? '—' : usd(a.avgCard)} sub="per delivered card" />
        <StatCard
          label="Success rate"
          value={a.successRate === null ? '—' : `${(a.successRate * 100).toFixed(1)}%`}
          sub={a.attempted ? `${Math.round((a.successRate ?? 0) * a.attempted)} of ${a.attempted} delivered` : 'no paid orders yet'}
          tone={a.successRate === null ? undefined : a.successRate >= 0.9 ? 'good' : a.successRate < 0.6 ? 'bad' : 'warn'}
        />
        <StatCard label="Refused by rules" value={a.refused} sub={`of ${a.decisions} checks`} tone={a.refused ? 'warn' : undefined} />
      </div>

      <Card className="mt-4" title={`Spend per day — last ${days} days`}>
        <SpendArea points={a.points} height={days > 30 ? 200 : 220} />
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Spend by agent">
          {a.byAgent.length ? (
            <RankBars
              rows={a.byAgent.map((r) => ({
                key: r.name,
                label: byName.get(r.name) ? (
                  <Link href={`/dashboard/agents/${byName.get(r.name)!.id}`} className="no-underline hover:text-[#6a49d8]">
                    {byName.get(r.name)!.label}
                  </Link>
                ) : (
                  r.name
                ),
                sub: `${r.cards} card${r.cards === 1 ? '' : 's'}`,
                value: r.usd,
                display: usd(r.usd),
              }))}
            />
          ) : (
            <EmptyState title="No spend in this range">Delivered cards are ranked here by agent.</EmptyState>
          )}
        </Card>
        <Card title="Spend by shop">
          {a.byShop.length ? (
            <RankBars rows={a.byShop.map((r) => ({ key: r.host, label: <span className="font-mono text-[12.5px]">{r.host}</span>, sub: `${r.cards} card${r.cards === 1 ? '' : 's'}`, value: r.usd, display: usd(r.usd) }))} />
          ) : (
            <EmptyState title="No spend in this range">The shops your agents paid show up here.</EmptyState>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Order outcomes">
          {a.orders ? (
            <SegmentBar
              label="Order outcomes"
              parts={[
                { key: 'delivered', label: 'Delivered', value: a.outcomes.delivered, dot: 'green' },
                { key: 'in_flight', label: 'In flight', value: a.outcomes.in_flight, dot: 'yellow' },
                { key: 'refunded', label: 'Refunded', value: a.outcomes.refunded, dot: 'blue' },
                { key: 'failed', label: 'Failed or expired', value: a.outcomes.failed, dot: 'red' },
              ]}
            />
          ) : (
            <EmptyState title="No orders in this range">Each order lands in one of four outcomes: delivered, in flight, refunded or failed.</EmptyState>
          )}
        </Card>
        <Card title="Why orders were refused">
          {a.refusalsByRule.length ? (
            <RankBars rows={a.refusalsByRule.map((r) => ({ key: r.rule, label: RULE_LABEL[r.rule] ?? r.rule, sub: <span className="font-mono">{r.rule}</span>, value: r.count, display: String(r.count) }))} />
          ) : (
            <EmptyState title="Nothing refused">When an order breaks an rule, the rule is counted here.</EmptyState>
          )}
        </Card>
      </div>
    </>
  );
}
