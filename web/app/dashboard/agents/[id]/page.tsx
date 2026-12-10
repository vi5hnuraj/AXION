import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AxionError } from '@axion402/core';
import { getAgent, getContext } from '@axion402/backend';
import { ChangeLimits, RemoveAgent, TopUp } from '@/app/components/dashboard/AgentActions';
import SetupPanel from '@/app/components/dashboard/SetupPanel';
import SpendArea from '@/app/components/dashboard/SpendArea';
import { Card, CardLink, EmptyState, OrderBadge, PageHeader, StatCard, StatePill, Switch } from '@/app/components/dashboard/ui';
import { RULE_LABEL, agentStatus, shownPhase, spendByDay, trim, usd } from '@/app/lib/dashboard';
import { ENS_APP_URL, AEVUM_EXPLORER, shortHex, timeAgo } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

function Control({ on, label, hint, value }: { on: boolean; label: string; hint: string; value: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span className="mt-0.5">
        <Switch on={on} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-[#1b1535]">{label}</p>
        <p className="mt-0.5 text-[11.5px] text-[#7d7797]">{hint}</p>
      </div>
      <p className={`shrink-0 text-right font-mono text-[12px] ${on ? 'text-[#1b1535]' : 'text-[#8d87a8]'}`}>{value}</p>
    </li>
  );
}

export default async function AgentDetailPage({ params }: Params) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/agents');
  const { id } = await params;
  const ctx = await getContext();
  const agent = await getAgent(ctx, user.id, id).catch((e) => {
    if (e instanceof AxionError && e.code === 'not_found') notFound();
    throw e;
  });
  const [status, orders, decisions] = await Promise.all([agentStatus(ctx, agent), ctx.orders.listForAgent(agent, 100), ctx.orders.decisions(agent.ens_name, 12, agent.claimed_at !== null ? agent.address : null)]);
  const now = Date.now();
  const delivered = orders.filter((o) => o.phase === 'ready');
  const totalSpent = delivered.reduce((s, o) => s + Number(o.amount_usd), 0);
  const refused = decisions.filter((d) => d.decision !== 'approved').length;
  const settled = orders.filter((o) => ['ready', 'failed', 'refunded', 'refund_pending', 'rejected'].includes(o.phase)).length;
  const b = status.budget;
  const bal = status.balances;
  const usedPct = b ? Math.min(100, (Number(b.spent_24h_usd) / Math.max(Number(b.daily_cap_usd), 0.01)) * 100) : 0;

  return (
    <>
      <PageHeader
        crumbs={[{ href: '/dashboard/agents', label: 'Agents' }]}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {agent.label}
            <StatePill state={status.state} />
          </span>
        }
        sub={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[12px]">
            <a href={`/dashboard/agents`} target="_blank" rel="noreferrer" className="text-[#6a6483] no-underline hover:text-[#6a49d8]">
              {agent.ens_name}
            </a>
            {agent.address && (
              <a href={`${AEVUM_EXPLORER}/address/${agent.address}`} target="_blank" rel="noreferrer" className="text-[#6a6483] no-underline hover:text-[#6a49d8]">
                {shortHex(agent.address)}
              </a>
            )}
            {status.block_number && <span className="text-[#8d87a8]">rules read at block {status.block_number}</span>}
          </span>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Total spent" value={usd(totalSpent)} sub="on delivered cards" />
            <StatCard label="Delivered" value={delivered.length} sub={settled ? `${Math.round((delivered.length / settled) * 100)}% success` : 'no paid orders yet'} tone={settled && delivered.length === settled ? 'good' : undefined} />
            <StatCard label="Refused" value={refused} sub="by rules, recent" tone={refused ? 'warn' : undefined} />
            <StatCard label="Balance" value={bal ? `$${trim(bal.usdc)}` : '—'} sub={bal ? `${trim(bal.usdc)} tUSD8 · ${trim(bal.eth, 4)} tQDAY` : agent.address ? 'chain unreadable' : 'no wallet yet'} />
          </div>

          <Card title="Spend — last 14 days">
            <SpendArea points={spendByDay(orders, now)} height={210} />
          </Card>

          <Card title="Recent orders" pad={false} action={<CardLink href={`/dashboard/orders?q=${encodeURIComponent(agent.ens_name)}`}>View all →</CardLink>}>
            {orders.length === 0 ? (
              <EmptyState title="No orders yet">
                {status.state === 'ready' ? 'Ask the agent to buy something, for example a $0.50 card for the demo shop.' : 'Finish the setup on the right, then the agent can buy.'}
              </EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="d-table min-w-[600px]">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Shop</th>
                      <th className="num">Amount</th>
                      <th>Status</th>
                      <th className="num">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.slice(0, 10).map((o) => (
                      <tr key={o.order_id}>
                        <td>
                          <Link href={`/dashboard/orders?order=${o.order_id}`} className="row-link font-mono text-[12.5px] text-[#3a3453] no-underline">
                            {o.order_id.slice(2, 10)}
                          </Link>
                        </td>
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

          <Card title="rule decisions" pad={false} action={<CardLink href="/dashboard/audit">Audit log →</CardLink>}>
            {decisions.length === 0 ? (
              <EmptyState title="No decisions yet">Each order request is saved here with the rule that decided it.</EmptyState>
            ) : (
              <ul className="divide-y divide-[#e7e2f3]">
                {decisions.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-[13px] text-[#1b1535]">
                        <span className={`d-badge ${d.decision === 'approved' ? 't-green' : d.decision === 'pending_approval' ? 't-amber' : 't-red'}`}>
                          <span className="d-dot" aria-hidden="true" />
                          {d.decision === 'approved' ? 'Approved' : d.decision === 'pending_approval' ? 'Held' : 'Refused'}
                        </span>
                        {d.amount_usd && <span className="font-mono">${d.amount_usd}</span>}
                        <span className="text-[#6a6483]">{RULE_LABEL[d.rule] ?? d.rule}</span>
                      </p>
                      <p className="mt-1 text-[12px] text-[#7d7797]">{d.reason}</p>
                    </div>
                    <p className="text-right font-mono text-[11.5px] text-[#7d7797]">
                      {timeAgo(d.created_at, now)}
                      {d.block_number && (
                        <a href={`${AEVUM_EXPLORER}/block/${d.block_number}`} target="_blank" rel="noreferrer" className="block text-[#7d7797] no-underline hover:text-[#6a49d8]">
                          block {d.block_number}
                        </a>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="d-card h-fit divide-y divide-[#e7e2f3]">
          <section className="p-5">
            <p className="d-label">Agent balance</p>
            <p className="mt-3 font-mono text-[30px] font-semibold leading-none tabular-nums text-[#1b1535]">{bal ? `$${trim(bal.usdc)}` : '—'}</p>
            <p className="mt-2 font-mono text-[11.5px] text-[#7d7797]">{bal ? `${trim(bal.usdc, 4)} tUSD8 · ${trim(bal.eth, 4)} tQDAY` : agent.address ? 'Aevum could not be read just now' : 'Shown once the agent connects'}</p>
            <div className="mt-4">
              <TopUp address={agent.address} explorer={agent.address ? `${AEVUM_EXPLORER}/address/${agent.address}` : null} />
            </div>
          </section>

          <section className="p-5">
            <div className="flex items-center justify-between gap-3">
              <p className="d-label">Spending controls</p>
              <span className="d-badge t-gray">
                <span className="d-dot" aria-hidden="true" />
                from the agent row
              </span>
            </div>
            <ul className="mt-2 divide-y divide-[#e7e2f3]">
              <Control on={b ? b.status === 'active' : false} label="Spending on" hint="Off means paused: new orders are refused" value={b ? b.status : '—'} />
              <Control
                on={Boolean(b)}
                label="Per-card limit"
                hint="Most a single card can be"
                value={b ? `$${b.card_cap_usd}` : agent.card_cap_usd ? `$${agent.card_cap_usd} planned` : '—'}
              />
              <Control
                on={Boolean(b)}
                label="Daily limit"
                hint={b ? `$${b.remaining_24h_usd} left in the last 24h` : 'Total over any 24 hours'}
                value={b ? `$${b.daily_cap_usd}` : agent.daily_cap_usd ? `$${agent.daily_cap_usd} planned` : '—'}
              />
              <Control
                on={Boolean(b?.approve_above_usd ?? (!b && agent.approve_above_usd))}
                label="Require approval above"
                hint="Larger orders wait for the approver’s signature"
                value={b ? (b.approve_above_usd ? `$${b.approve_above_usd}` : 'off') : agent.approve_above_usd ? `$${agent.approve_above_usd} planned` : 'off'}
              />
              <Control
                on={Boolean(b?.merchant_hosts)}
                label="Shop allowlist"
                hint="Cards only go to these checkout hosts"
                value={b?.merchant_hosts ? b.merchant_hosts.join(', ') : 'any shop'}
              />
            </ul>
            {b && (
              <div className="mt-2">
                <div className="flex justify-between font-mono text-[11px] text-[#7d7797]">
                  <span>Spent 24h ${b.spent_24h_usd}</span>
                  <span>of ${b.daily_cap_usd}</span>
                </div>
                <div
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#f1edfa]"
                  role="progressbar"
                  aria-label="Spent in the last 24 hours against the daily limit"
                  aria-valuenow={Number(b.spent_24h_usd)}
                  aria-valuemin={0}
                  aria-valuemax={Number(b.daily_cap_usd)}
                >
                  <div className={`h-full rounded-full ${usedPct > 85 ? 'bg-[#ea580c]' : 'bg-[#7c5ce8]'}`} style={{ width: `${usedPct}%` }} />
                </div>
              </div>
            )}
            {!b && <p className="mt-2 text-[12px] leading-relaxed text-[#6a6483]">{status.rules_problem ?? 'Not saved yet.'}</p>}
            <div className="mt-4">
              <ChangeLimits
                ensName={agent.ens_name}
                address={agent.address}
                cardCap={b?.card_cap_usd ?? agent.card_cap_usd ?? '20'}
                dailyCap={b?.daily_cap_usd ?? agent.daily_cap_usd ?? '50'}
                approveAbove={b?.approve_above_usd ?? agent.approve_above_usd}
              />
            </div>
          </section>

          {status.state !== 'ready' && (
            <section className="p-5">
              <p className="d-label mb-4">Setup</p>
              <SetupPanel agentId={agent.id} ensName={agent.ens_name} refreshOnChange showWallet={false} />
            </section>
          )}

          <section className="p-5">
            <RemoveAgent agentId={agent.id} label={agent.label} />
            <p className="mt-2 text-[11.5px] leading-relaxed text-[#8d87a8]">Removes it from this dashboard only. Its agent rules, wallet and orders stay.</p>
          </section>
        </aside>
      </div>
    </>
  );
}
