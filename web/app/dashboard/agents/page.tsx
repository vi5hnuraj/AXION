import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, listAgents } from '@axion402/backend';
import NewAgentDrawer from '@/app/components/dashboard/NewAgentDrawer';
import { ButtonLink, Card, EmptyState, FilterChips, PageHeader, SearchBox, STATE_TONE, StatePill } from '@/app/components/dashboard/ui';
import { STATE_LABEL, accountOrders, agentStatus, trim, usd, type AgentState } from '@/app/lib/dashboard';
import { shortHex, timeAgo } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

type Search = { searchParams: Promise<{ new?: string; state?: string; q?: string }> };

const ORDER: AgentState[] = ['ready', 'needs_funds', 'needs_rules', 'waiting', 'paused'];

export default async function AgentsPage({ searchParams }: Search) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/agents');
  const { new: isNew, state = 'all', q = '' } = await searchParams;
  const ctx = await getContext();
  const agents = await listAgents(ctx, user.id);
  const [statuses, orders] = await Promise.all([Promise.all(agents.map((a) => agentStatus(ctx, a))), accountOrders(ctx, agents)]);
  const now = Date.now();
  const week = now - 7 * 24 * 60 * 60 * 1000;

  const needle = q.trim().toLowerCase();
  const rows = statuses.filter(
    (s) =>
      (state === 'all' || s.state === state) &&
      (!needle || [s.agent.label, s.agent.ens_name, s.agent.address ?? ''].some((v) => v.toLowerCase().includes(needle))),
  );
  const count = (v: string) => (v === 'all' ? statuses.length : statuses.filter((s) => s.state === v).length);
  const active = count('ready');

  return (
    <>
      <PageHeader title="Agents" sub={`${agents.length} total · ${active} active`} action={<ButtonLink href="/dashboard/agents?new=1">New agent</ButtonLink>} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder="Search agents by name or wallet" label="Search agents" value={q} hidden={{ state: state !== 'all' ? state : undefined }} />
        <FilterChips
          base="/dashboard/agents"
          param="state"
          current={state}
          keep={{ q: q || undefined }}
          options={[{ value: 'all', label: 'All', count: count('all') }, ...ORDER.map((s) => ({ value: s, label: STATE_LABEL[s], count: count(s), tone: STATE_TONE[s] }))]}
        />
      </div>

      <Card pad={false}>
        {agents.length === 0 ? (
          <EmptyState title="No agents yet" action={<ButtonLink href="/dashboard/agents?new=1">Create first agent</ButtonLink>}>
            Create an agent to give an AI its own wallet that only buys within the limits you set for it.
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState
            title="Nothing matches"
            action={
              <Link href="/dashboard/agents" className="d-btn-ghost">
                Clear filters
              </Link>
            }
          >
            No agent matches that search and state.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="d-table min-w-[880px]">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>State</th>
                  <th>Caps</th>
                  <th className="num">Balance</th>
                  <th className="num">Spent 7d</th>
                  <th className="num">Last order</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const mine = orders.filter((o) => o.agent === s.agent.ens_name);
                  const spent7d = mine.filter((o) => o.phase === 'ready' && o.created_at > week).reduce((t, o) => t + Number(o.amount_usd), 0);
                  return (
                    <tr key={s.agent.id}>
                      <td>
                        <Link href={`/dashboard/agents/${s.agent.id}`} className="row-link font-medium text-[#1b1535] no-underline">
                          {s.agent.label}
                        </Link>
                        <p className="mt-0.5 font-mono text-[11.5px] text-[#7d7797]">
                          {s.agent.ens_name}
                          {s.agent.address ? ` · ${shortHex(s.agent.address)}` : ''}
                        </p>
                      </td>
                      <td>
                        <StatePill state={s.state} />
                      </td>
                      <td className="font-mono text-[12px] text-[#3a3453]">
                        {s.budget ? (
                          <>
                            ${s.budget.card_cap_usd} / card · ${s.budget.daily_cap_usd} / day
                          </>
                        ) : (
                          <span className="text-[#8d87a8]">not saved yet</span>
                        )}
                      </td>
                      <td className="num">
                        {s.balances ? (
                          <>
                            <span className="text-[#1b1535]">${trim(s.balances.usdc)}</span>
                            <span className="block text-[11px] text-[#7d7797]">{trim(s.balances.eth, 4)} tQDAY</span>
                          </>
                        ) : (
                          <span className="text-[#8d87a8]">—</span>
                        )}
                      </td>
                      <td className="num text-[#1b1535]">{usd(spent7d)}</td>
                      <td className="num text-[12.5px] text-[#6a6483]">{mine[0] ? timeAgo(mine[0].created_at, now) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {isNew && <NewAgentDrawer closeHref="/dashboard/agents" />}
    </>
  );
}
