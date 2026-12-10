import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, listAgents } from '@axion402/backend';
import { ApprovalRow } from '@/app/components/dashboard/AgentActions';
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from '@/app/components/dashboard/ui';
import { accountOrders } from '@/app/lib/dashboard';
import { shortHex, timeAgo } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

export default async function ApprovalsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/approvals');
  const ctx = await getContext();
  const agents = await listAgents(ctx, user.id);
  const waiting = (await accountOrders(ctx, agents)).filter((o) => o.phase === 'awaiting_approval');
  const names = [...new Set(waiting.map((o) => o.agent))];
  const approvers = new Map<string, string | null>(
    await Promise.all(
      names.map(async (n) => {
        try {
          const raw = (await ctx.ens.readAgent(n)).records.approver;
          return [n, raw ? raw.trim() : null] as [string, string | null];
        } catch {
          return [n, null] as [string, string | null];
        }
      }),
    ),
  );
  const now = Date.now();

  return (
    <>
      <PageHeader title="Approvals" sub="Orders above an agent’s approval limit wait here until the approver the owner set signs." />
      {waiting.length === 0 ? (
        <Card>
          <EmptyState title="Nothing to approve" action={<ButtonLink href="/dashboard/agents" icon={null} variant="ghost">Go to agents</ButtonLink>}>
            Set <span className="font-mono text-[#3a3453]">Ask me to approve above</span> on an agent, and orders over that amount wait here for a signature.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {waiting.map((o) => {
            const owned = agents.find((a) => a.ens_name === o.agent);
            const approver = approvers.get(o.agent) ?? null;
            return (
              <Card key={o.order_id}>
                <div className="flex flex-wrap items-start justify-between gap-5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-3">
                      <p className="font-mono text-[26px] font-semibold tabular-nums text-[#1b1535]">${o.amount_usd}</p>
                      <Badge tone="amber">Needs approval</Badge>
                    </div>
                    <p className="mt-2 text-[13.5px] text-[#3a3453]">
                      <Link href={owned ? `/dashboard/agents/${owned.id}` : '/dashboard/agents'} className="font-medium text-[#1b1535] no-underline hover:text-[#6a49d8]">
                        {owned?.label ?? o.agent}
                      </Link>
                      <span className="text-[#6a6483]"> wants a card for {o.merchant ?? 'a shop'} · {timeAgo(o.created_at, now)}</span>
                    </p>
                    <p className="mt-1.5 font-mono text-[11.5px] text-[#7d7797]">
                      order {o.order_id.slice(2, 10)} · approver {approver ? shortHex(approver) : 'not set yet'}
                    </p>
                  </div>
                  <div className="w-full max-w-xs">
                    <ApprovalRow orderId={o.order_id} service={ctx.service} approver={approver} />
                    <p className="mt-2 text-[11.5px] text-[#8d87a8]">Signing happens in the approver’s browser wallet.</p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
