'use client';

import { RECORD_KEYS, type OrderView, type RecordField } from '@axion402/core';
import ApprovalButtons from '@/app/components/ApprovalButtons';
import OrderStatusPill from '@/app/components/OrderStatusPill';
import SpendChart from '@/app/components/SpendChart';
import { usePoll } from '@/app/lib/usePoll';
import type { AgentResponse } from '@/app/lib/types';
import { ENS_APP_URL, AEVUM_EXPLORER, explorerFor, shortHex, timeAgo } from '@/app/lib/format';

export interface AgentPanelProps {
  name: string;
  /** The service's agent name, which approvals are signed for. */
  service: string | null;
  /** Chain the escrow runs on, for transaction links. */
  chainId: number | null;
}

interface RecordRow {
  field: RecordField;
  label: string;
  /** Whether the parent name's value acts as a ceiling for this record. */
  ceiling: boolean;
}

const RECORD_ROWS: RecordRow[] = [
  { field: 'status', label: 'Status', ceiling: true },
  { field: 'cardCap', label: 'Most for one card (USD)', ceiling: true },
  { field: 'dailyCap', label: 'Most in 24 hours (USD)', ceiling: true },
  { field: 'merchants', label: 'Allowed merchant hosts', ceiling: true },
  { field: 'approveAbove', label: 'Approval needed above (USD)', ceiling: false },
  { field: 'approver', label: 'Approver', ceiling: false },
  { field: 'hold', label: 'Hold (set by the service)', ceiling: true },
];

type Tone = 'ok' | 'warn' | 'bad' | 'idle';
const TONES: Record<Tone, string> = {
  ok: 'border-green-700 bg-green-950/50 text-green-200',
  warn: 'border-amber-700 bg-amber-950/50 text-amber-200',
  bad: 'border-red-800 bg-red-950/50 text-red-200',
  idle: 'border-zinc-700 bg-zinc-900 text-zinc-300',
};

function statusOf(d: AgentResponse): { label: string; tone: Tone } {
  if (!d.address) return { label: 'No address record', tone: 'idle' };
  if (!d.budget) return { label: 'Refusing orders', tone: 'bad' };
  if (d.budget.hold) return { label: 'On hold', tone: 'bad' };
  if (d.budget.status === 'paused (parent)') return { label: 'Paused by parent', tone: 'warn' };
  if (d.budget.status !== 'active') return { label: 'Paused', tone: 'warn' };
  return { label: 'Active', tone: 'ok' };
}

function inEffect(field: RecordField, d: AgentResponse): string {
  const b = d.budget;
  if (!b) return '—';
  switch (field) {
    case 'status':
      return b.status;
    case 'cardCap':
      return `$${b.card_cap_usd}`;
    case 'dailyCap':
      return `$${b.daily_cap_usd}`;
    case 'merchants':
      if (b.merchant_hosts == null) return 'Any host';
      return b.merchant_hosts.length ? b.merchant_hosts.join(', ') : 'No hosts allowed';
    case 'approveAbove':
      return b.approve_above_usd ? `$${b.approve_above_usd}` : 'never';
    case 'approver':
      return d.records.approver ? shortHex(d.records.approver) : '—';
    case 'hold':
      return b.hold ?? 'none';
  }
}

function RecordValue({ value, field }: { value: string | null | undefined; field: RecordField }) {
  if (value === null || value === undefined || value.trim() === '') return <span className="muted">not set</span>;
  if (field === 'approver' && /^0x[0-9a-fA-F]{40}$/.test(value)) {
    return (
      <a className="link font-mono" href={`${AEVUM_EXPLORER}/address/${value}`} target="_blank" rel="noreferrer">
        {shortHex(value)}
      </a>
    );
  }
  return <span className="font-mono">{value}</span>;
}

function TxLink({ label, hash, explorer }: { label: string; hash: string | null; explorer: string | null }) {
  if (!hash) return null;
  return explorer ? (
    <a className="link mr-2 whitespace-nowrap" href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer" title={hash}>
      {label}
    </a>
  ) : (
    <span className="mr-2 whitespace-nowrap font-mono" title={hash}>
      {label} {shortHex(hash)}
    </span>
  );
}

const ERROR_TEXT: Record<string, string> = {
  rejected_by_approver: 'Rejected by the approver.',
  approval_expired: 'Nobody approved it in time.',
  merchant_not_allowed_before_issue: 'The merchant list blocked issuance, so the payment was refunded.',
};

function orderNote(o: OrderView, approver: string | null): string | null {
  if (o.phase === 'awaiting_approval') {
    return approver ? `Waiting for ${shortHex(approver)} to approve.` : 'Waiting for the approver.';
  }
  if (o.error) return ERROR_TEXT[o.error] ?? o.error.replaceAll('_', ' ');
  return o.decision?.reason ?? null;
}

export default function AgentPanel({ name, service, chainId }: AgentPanelProps) {
  const { data, error, loading, updatedAt, refresh } = usePoll<AgentResponse>(`/v1/agents/${encodeURIComponent(name)}`);
  const explorer = explorerFor(chainId);

  if (loading && !data) {
    return <p className="muted">Reading {name}…</p>;
  }
  if (!data) {
    return (
      <div className="panel p-5">
        <h1 className="font-mono text-xl font-semibold">{name}</h1>
        <p className="mt-3 text-red-300">{error?.message ?? 'Could not load this agent.'}</p>
      </div>
    );
  }

  const status = statusOf(data);
  const approver = data.records.approver ?? null;

  return (
    <div className="space-y-6">
      <section>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-2xl font-semibold break-all">{data.agent}</h1>
          <span className={`rounded-full border px-3 py-0.5 text-sm ${TONES[status.tone]}`}>{status.label}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm muted">
          <span>
            Wallet{' '}
            {data.address ? (
              <a className="link font-mono" href={`${AEVUM_EXPLORER}/address/${data.address}`} target="_blank" rel="noreferrer">
                {shortHex(data.address)}
              </a>
            ) : (
              'not set'
            )}
          </span>
          {data.block_number && (
            <span>
              Rules read at block{' '}
              <a className="link font-mono" href={`${AEVUM_EXPLORER}/block/${data.block_number}`} target="_blank" rel="noreferrer">
                {data.block_number}
              </a>
            </span>
          )}
          <a className="link" href={`/dashboard/agents`} target="_blank" rel="noreferrer">
            Edit records in the rules app
          </a>
          {updatedAt && <span>Updated {timeAgo(updatedAt)}</span>}
        </div>
        {error && <p className="mt-2 text-sm text-amber-300">Last refresh failed: {error.message}. Showing the previous read.</p>}
      </section>

      {!data.address && (
        <div className="panel p-5 text-sm">
          This name has no wallet linked yet, so it is not an agent yet. Its owner connects a wallet to the agent row, and
          wallet and adds the rule records below.
        </div>
      )}

      {data.policy_error && (
        <div className="rounded-xl border border-red-900 bg-red-950/40 p-5 text-sm">
          <p className="font-semibold text-red-200">Orders are refused right now</p>
          <p className="mt-1 text-red-200/80">{data.policy_error.message}</p>
        </div>
      )}

      {data.budget && (
        <SpendChart
          spentUsd={data.budget.spent_24h_usd}
          dailyCapUsd={data.budget.daily_cap_usd}
          remainingUsd={data.budget.remaining_24h_usd}
          cardCapUsd={data.budget.card_cap_usd}
          approveAboveUsd={data.budget.approve_above_usd}
        />
      )}

      <section className="panel overflow-x-auto">
        <div className="px-5 pt-5">
          <h2 className="font-semibold">Agent rules</h2>
          <p className="mt-1 text-sm muted">
            Text records the owner writes. The agent cannot change them.
            {data.parent && (
              <>
                {' '}Records on <span className="font-mono">{data.parent.name}</span> can lower caps, restrict merchant hosts,
                and pause agents under that name.
              </>
            )}
          </p>
        </div>
        <table className="data-table mt-3">
          <thead>
            <tr>
              <th>Record</th>
              <th>On {data.agent}</th>
              {data.parent && <th>On {data.parent.name}</th>}
              <th>In effect</th>
            </tr>
          </thead>
          <tbody>
            {RECORD_ROWS.map((row) => (
              <tr key={row.field}>
                <td>
                  <div>{row.label}</div>
                  <div className="font-mono text-xs muted">{RECORD_KEYS[row.field]}</div>
                </td>
                <td>
                  <RecordValue value={data.records[row.field]} field={row.field} />
                </td>
                {data.parent && (
                  <td>
                    {row.ceiling ? (
                      <RecordValue value={data.parent.records?.[row.field]} field={row.field} />
                    ) : (
                      <span className="muted">n/a</span>
                    )}
                  </td>
                )}
                <td className="font-mono">{inEffect(row.field, data)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel overflow-x-auto">
        <div className="px-5 pt-5">
          <h2 className="font-semibold">Orders</h2>
          <p className="mt-1 text-sm muted">
            Newest first. Card numbers never reach this page, only the last four digits.
          </p>
          <p className="mt-2 text-sm muted">
            Orders are fulfilled one of two ways. The <span className="text-zinc-300">Axion single-use card</span> is our own
            card rail: the issuer returns a card number capped at the order amount. A{' '}
            <span className="text-zinc-300">voucher reward</span> is our reward rail: the voucher provider issues the reward
            and the order carries a code and a redemption link.
          </p>
        </div>
        {data.orders.length === 0 ? (
          <p className="px-5 py-5 text-sm muted">No orders yet.</p>
        ) : (
          <table className="data-table mt-3">
            <thead>
              <tr>
                <th>When</th>
                <th>Amount</th>
                <th>For</th>
                <th>State</th>
                <th>Card / reward</th>
                <th>Escrow</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.order_id}>
                  <td className="whitespace-nowrap muted" title={new Date(o.created_at).toLocaleString()}>
                    {timeAgo(o.created_at)}
                  </td>
                  <td className="whitespace-nowrap font-mono">${o.amount_usd}</td>
                  <td>
                    <div>{o.sku ?? o.product}</div>
                    {o.merchant && <div className="text-xs muted">at {o.merchant}</div>}
                  </td>
                  <td>
                    <OrderStatusPill phase={o.phase === 'paid' && o.tx.refund ? 'refund_pending' : o.phase} product={o.product} />
                  </td>
                  <td className="whitespace-nowrap">
                    {o.card ? (
                      <>
                        <div className="text-sm">Axion single-use card</div>
                        <span className="font-mono">
                          {o.card.brand} ···· {o.card.last4}
                        </span>
                        {o.card.test_mode && <div className="text-xs text-amber-300/80">test card</div>}
                      </>
                    ) : o.voucher ? (
                      <>
                        <div className="text-sm">Voucher reward</div>
                        <div className="text-xs muted">
                          {o.voucher.brand}
                          {o.voucher.provider === 'mock' ? ' · mock supplier' : ` · via ${o.voucher.provider}`}
                        </div>
                        {o.voucher.test_mode && <div className="text-xs text-amber-300/80">test reward</div>}
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    <TxLink label="pay" hash={o.tx.pay} explorer={explorer} />
                    <TxLink label="settle" hash={o.tx.settle} explorer={explorer} />
                    <TxLink label="refund" hash={o.tx.refund} explorer={explorer} />
                    {!o.tx.pay && !o.tx.settle && !o.tx.refund && <span className="muted">—</span>}
                  </td>
                  <td className="min-w-56 text-zinc-300">
                    {orderNote(o, approver)}
                    {o.phase === 'awaiting_approval' && service && (
                      <ApprovalButtons orderId={o.order_id} service={service} approver={approver} onDone={refresh} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel overflow-x-auto">
        <div className="px-5 pt-5">
          <h2 className="font-semibold">Decisions</h2>
          <p className="mt-1 text-sm muted">
            Every order request, with the rule that decided it and the rules read it was read at.
          </p>
        </div>
        {data.decisions.length === 0 ? (
          <p className="px-5 py-5 text-sm muted">No requests yet.</p>
        ) : (
          <table className="data-table mt-3">
            <thead>
              <tr>
                <th>When</th>
                <th>Amount</th>
                <th>Outcome</th>
                <th>Reason</th>
                <th>rules read</th>
              </tr>
            </thead>
            <tbody>
              {data.decisions.map((dec) => (
                <tr key={dec.id}>
                  <td className="whitespace-nowrap muted">{timeAgo(dec.created_at)}</td>
                  <td className="whitespace-nowrap font-mono">{dec.amount_usd ? `$${dec.amount_usd}` : '—'}</td>
                  <td className="whitespace-nowrap">
                    <span
                      className={
                        dec.decision === 'approved'
                          ? 'text-green-300'
                          : dec.decision === 'pending_approval'
                            ? 'text-amber-300'
                            : 'text-red-300'
                      }
                    >
                      {dec.decision === 'pending_approval' ? 'needs approval' : dec.decision}
                    </span>
                    <div className="font-mono text-xs muted">{dec.rule}</div>
                  </td>
                  <td className="min-w-64 text-zinc-300">{dec.reason}</td>
                  <td className="font-mono">
                    {dec.block_number ? (
                      <a className="link" href={`${AEVUM_EXPLORER}/block/${dec.block_number}`} target="_blank" rel="noreferrer">
                        {dec.block_number}
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
