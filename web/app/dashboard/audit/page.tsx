import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, listAgents } from '@axion402/backend';
import { Card, EmptyState, FilterChips, PageHeader, type Tone } from '@/app/components/dashboard/ui';
import { RULE_LABEL, accountDecisions } from '@/app/lib/dashboard';
import { AEVUM_EXPLORER, timeAgo } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

type Search = { searchParams: Promise<{ show?: string }> };

const RESULT: Record<string, { label: string; tone: Tone }> = {
  approved: { label: 'Approved', tone: 'green' },
  pending_approval: { label: 'Held', tone: 'amber' },
  blocked: { label: 'Refused', tone: 'red' },
};

export default async function AuditLogPage({ searchParams }: Search) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/audit');
  const { show = 'all' } = await searchParams;
  const ctx = await getContext();
  const agents = await listAgents(ctx, user.id);
  const decisions = await accountDecisions(ctx, agents);
  const count = (v: string) => (v === 'all' ? decisions.length : decisions.filter((d) => d.decision === v).length);
  const rows = show === 'all' ? decisions : decisions.filter((d) => d.decision === show);
  const now = Date.now();

  return (
    <>
      <PageHeader title="Audit log" sub="Every order request your agents made, the rule that decided it, and the block the rules were read at." />
      <div className="mb-4">
        <FilterChips
          base="/dashboard/audit"
          param="show"
          current={show}
          options={[
            { value: 'all', label: 'All', count: count('all') },
            ...Object.entries(RESULT).map(([value, r]) => ({ value, label: r.label, tone: r.tone, count: count(value) })),
          ]}
        />
      </div>
      <Card pad={false}>
        {rows.length === 0 ? (
          <EmptyState title="No decisions yet">When an agent asks for a card, the check against its agent rules is written here.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="d-table min-w-[900px]">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Agent</th>
                  <th className="num">Amount</th>
                  <th>Result</th>
                  <th>Rule</th>
                  <th>Reason</th>
                  <th className="num">rules read</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 200).map((d) => {
                  const owned = agents.find((a) => a.ens_name === d.agent);
                  const r = RESULT[d.decision] ?? { label: d.decision, tone: 'gray' as Tone };
                  return (
                    <tr key={`${d.agent}-${d.id}`}>
                      <td className="whitespace-nowrap font-mono text-[12px] text-[#6a6483]">{timeAgo(d.created_at, now)}</td>
                      <td>
                        <Link href={owned ? `/dashboard/agents/${owned.id}` : '/dashboard/agents'} className="text-[#1b1535] no-underline hover:text-[#6a49d8]">
                          {owned?.label ?? d.agent}
                        </Link>
                      </td>
                      <td className="num text-[#1b1535]">{d.amount_usd ? `$${d.amount_usd}` : '—'}</td>
                      <td>
                        <span className={`d-badge t-${r.tone}`}>
                          <span className="d-dot" aria-hidden="true" />
                          {r.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-[12.5px] text-[#3a3453]">
                        {RULE_LABEL[d.rule] ?? d.rule}
                        <span className="block font-mono text-[11px] text-[#8d87a8]">{d.rule}</span>
                      </td>
                      <td className="max-w-[300px] text-[12px] text-[#6a6483]">{d.reason}</td>
                      <td className="num">
                        {d.block_number ? (
                          <a href={`${AEVUM_EXPLORER}/block/${d.block_number}`} target="_blank" rel="noreferrer" className="text-[12px] text-[#6a49d8] no-underline hover:text-[#4c2fb8]">
                            {d.block_number}
                          </a>
                        ) : (
                          <span className="text-[#8d87a8]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
