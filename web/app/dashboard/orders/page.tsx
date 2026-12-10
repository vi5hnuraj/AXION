import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getContext, listAgents } from '@axion402/backend';
import type { OrderView } from '@axion402/core';
import { Card, DrawerShell, EmptyState, Field, FilterChips, OrderBadge, PageHeader, SearchBox, type Tone } from '@/app/components/dashboard/ui';
import { RULE_LABEL, isInFlight, shownPhase } from '@/app/lib/dashboard';
import { AEVUM_EXPLORER, timeAgo } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

type Search = { searchParams: Promise<{ status?: string; q?: string; order?: string }> };

const GROUPS: { value: string; label: string; tone?: Tone; match: (o: OrderView) => boolean }[] = [
  { value: 'all', label: 'All', match: () => true },
  { value: 'in_flight', label: 'In flight', tone: 'yellow', match: (o) => isInFlight(o.phase) },
  { value: 'approval', label: 'Needs approval', tone: 'amber', match: (o) => o.phase === 'awaiting_approval' },
  { value: 'delivered', label: 'Delivered', tone: 'green', match: (o) => o.phase === 'ready' },
  { value: 'refunded', label: 'Refunded', tone: 'blue', match: (o) => ['refunded', 'refund_pending'].includes(shownPhase(o)) },
  { value: 'failed', label: 'Failed', tone: 'red', match: (o) => ['failed', 'rejected', 'expired'].includes(o.phase) },
];

function TxLink({ hash }: { hash: string | null }) {
  if (!hash) return <span className="text-[#8d87a8]">—</span>;
  return (
    <a href={`${AEVUM_EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer" className="font-mono text-[12px] text-[#6a49d8] no-underline hover:text-[#4c2fb8]">
      {hash.slice(0, 10)}…{hash.slice(-6)} ↗
    </a>
  );
}

export default async function OrdersPage({ searchParams }: Search) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/orders');
  const { status = 'all', q = '', order } = await searchParams;
  const ctx = await getContext();
  const [agents, orders] = await Promise.all([listAgents(ctx, user.id), ctx.orders.listForAccountOwner(user.id)]);
  const now = Date.now();
  const labelOf = (name: string) => agents.find((a) => a.ens_name === name)?.label ?? name;

  const needle = q.trim().toLowerCase().replace(/^0x/, '');
  const group = GROUPS.find((g) => g.value === status) ?? GROUPS[0]!;
  const rows = orders.filter(
    (o) =>
      group.match(o) &&
      (!needle ||
        [o.order_id.slice(2), o.agent, labelOf(o.agent), o.merchant ?? '', o.tx.pay ?? '', o.tx.settle ?? '', o.tx.refund ?? ''].some((v) => v.toLowerCase().replace(/^0x/, '').includes(needle))),
  );
  const selected = order ? orders.find((o) => o.order_id === order) : undefined;
  const keep = { status: status !== 'all' ? status : undefined, q: q || undefined };
  const closeQs = new URLSearchParams(Object.entries(keep).filter(([, v]) => v) as [string, string][]);
  const closeHref = `/dashboard/orders${closeQs.size ? `?${closeQs}` : ''}`;
  const inFlight = orders.filter((o) => isInFlight(o.phase)).length;
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const failedToday = orders.filter((o) => ['failed', 'rejected', 'expired'].includes(o.phase) && o.updated_at > dayAgo).length;

  return (
    <>
      <PageHeader title="Orders" sub={`${orders.length} total — ${inFlight} in flight, ${failedToday} failed today`} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder="Search by order id, agent, shop or tx" label="Search orders" value={q} hidden={{ status: status !== 'all' ? status : undefined }} />
        <FilterChips
          base="/dashboard/orders"
          param="status"
          current={group.value}
          keep={{ q: q || undefined }}
          options={GROUPS.map((g) => ({ value: g.value, label: g.label, tone: g.tone, count: orders.filter(g.match).length }))}
        />
      </div>

      <Card pad={false}>
        {rows.length === 0 ? (
          <EmptyState
            title={orders.length ? 'Nothing matches' : 'No orders yet'}
            action={
              orders.length ? (
                <Link href="/dashboard/orders" className="d-btn-ghost">
                  Clear filters
                </Link>
              ) : undefined
            }
          >
            {orders.length ? 'No order matches that search and status.' : 'Orders appear the moment one of your agents asks for a card.'}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="d-table min-w-[820px]">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Agent</th>
                  <th>Shop</th>
                  <th className="num">Amount</th>
                  <th>Card / reward</th>
                  <th>Status</th>
                  <th className="num">When</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => {
                  const qs = new URLSearchParams(closeQs);
                  qs.set('order', o.order_id);
                  return (
                    <tr key={o.order_id} className={o.order_id === order ? 'bg-[#f7f5fc]' : undefined}>
                      <td>
                        <Link href={`/dashboard/orders?${qs}`} scroll={false} className="row-link font-mono text-[12.5px] text-[#3a3453] no-underline">
                          {o.order_id.slice(2, 10)}
                        </Link>
                      </td>
                      <td className="text-[#1b1535]">{labelOf(o.agent)}</td>
                      <td className="text-[#6a6483]">{o.merchant ?? '—'}</td>
                      <td className="num text-[#1b1535]">${o.amount_usd}</td>
                      <td className="text-[12px] text-[#6a6483]">
                        {o.card ? (
                          <>
                            <div className="text-[#1b1535]">Axion single-use card</div>
                            <span className="font-mono">•••• {o.card.last4}</span>
                          </>
                        ) : o.voucher ? (
                          <>
                            <div className="text-[#1b1535]">Voucher reward</div>
                            <div>{o.voucher.brand}</div>
                            {o.voucher.link && (
                              <a
                                href={o.voucher.link}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#6a49d8] no-underline hover:text-[#4c2fb8]"
                              >
                                Redeem reward ↗
                              </a>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <OrderBadge phase={shownPhase(o)} />
                      </td>
                      <td className="num text-[12.5px] text-[#6a6483]">{timeAgo(o.created_at, now)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && (
        <DrawerShell title={`Order ${selected.order_id.slice(2, 10)}`} sub={`${labelOf(selected.agent)} · ${selected.agent}`} closeHref={closeHref}>
          <div className="mb-2 flex items-center gap-3">
            <OrderBadge phase={shownPhase(selected)} />
            <span className="font-mono text-[11.5px] text-[#7d7797]">updated {timeAgo(selected.updated_at, now)}</span>
          </div>
          <p className="font-mono text-[30px] font-semibold tabular-nums text-[#1b1535]">${selected.amount_usd}</p>
          <div className="mt-2 divide-y divide-[#e7e2f3]">
            <Field label="Order id">
              <span className="break-all font-mono text-[12px]">{selected.order_id}</span>
            </Field>
            <Field label="Shop">
              {selected.merchant ?? '—'}
              {selected.sku ? <span className="text-[#6a6483]"> · {selected.sku}</span> : null}
            </Field>
            {selected.card && (
              <Field label="Axion single-use card">
                {selected.card.brand || 'Test card'} ending <span className="font-mono">{selected.card.last4}</span>
                <span className="text-[#6a6483]">
                  {' '}
                  · exp {String(selected.card.exp_month).padStart(2, '0')}/{String(selected.card.exp_year).slice(-2)} · {selected.card.test_mode ? 'test mode' : 'live'}
                </span>
              </Field>
            )}
            {selected.voucher && (
              <Field label="Voucher reward">
                <span className="text-[#1b1535]">
                  {selected.voucher.brand}
                  <span className="text-[#6a6483]">
                    {' '}
                    · {selected.voucher.test_mode ? 'test reward' : 'live reward'} · via {selected.voucher.provider}
                  </span>
                </span>
                <span className="mt-0.5 block break-all font-mono text-[12px] text-[#6a6483]">reward {selected.voucher.reward_id}</span>
                {selected.voucher.code && (
                  <span className="mt-0.5 block font-mono text-[12px] text-[#1b1535]">code {selected.voucher.code}</span>
                )}
                {selected.voucher.link && (
                  <a
                    href={selected.voucher.link}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block font-mono text-[12.5px] text-[#6a49d8] no-underline hover:text-[#4c2fb8]"
                  >
                    Redeem reward ↗
                  </a>
                )}
              </Field>
            )}
            <Field label="Escrow payment">
              <TxLink hash={selected.tx.pay} />
            </Field>
            <Field label="Settlement">
              <TxLink hash={selected.tx.settle} />
            </Field>
            {selected.tx.refund && (
              <Field label="Refund">
                <TxLink hash={selected.tx.refund} />
              </Field>
            )}
            {selected.decision && (
              <Field label="Rule decision">
                <span className="text-[#1b1535]">{RULE_LABEL[selected.decision.rule] ?? selected.decision.rule}</span>
                <span className="mt-0.5 block text-[12px] text-[#6a6483]">{selected.decision.reason}</span>
                {selected.decision.block_number && <span className="mt-0.5 block font-mono text-[11.5px] text-[#7d7797]">read at block {selected.decision.block_number}</span>}
                {selected.decision.policy_hash && (
                  <span className="mt-0.5 block break-all font-mono text-[11px] text-[#7d7797]">policy {selected.decision.policy_hash}</span>
                )}
              </Field>
            )}
            {selected.error && (
              <Field label="Problem">
                <span className="text-[#dc2626]">{selected.error}</span>
              </Field>
            )}
            <Field label="Created">{new Date(selected.created_at).toLocaleString()}</Field>
          </div>
        </DrawerShell>
      )}
    </>
  );
}
