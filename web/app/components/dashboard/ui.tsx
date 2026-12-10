import Link from 'next/link';
import { STATE_LABEL, type AgentState } from '@/app/lib/agent-state';
import Icon from '@/app/components/dashboard/Icon';

// Building blocks for the dark dashboard. None of them use hooks, so pages stay server-rendered.

export type Tone = 'green' | 'blue' | 'yellow' | 'amber' | 'red' | 'violet' | 'gray';

export function PageHeader({
  title,
  sub,
  action,
  crumbs,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  action?: React.ReactNode;
  crumbs?: { href: string; label: string }[];
}) {
  return (
    <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {crumbs && (
          <nav className="mb-2 text-[13px] text-[var(--muted)]" aria-label="Breadcrumb">
            {crumbs.map((c) => (
              <span key={c.href}>
                <Link href={c.href} className="text-[var(--muted)] no-underline hover:text-[#1b1535]">
                  {c.label}
                </Link>
                <span className="mx-2 text-[#a8a2c0]">/</span>
              </span>
            ))}
          </nav>
        )}
        <h1 className="display text-[30px] text-[#1b1535]">{title}</h1>
        {sub && <div className="mt-1.5 text-[13px] text-[var(--muted)]">{sub}</div>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export function Card({
  title,
  action,
  children,
  className = '',
  pad = true,
}: {
  title?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  pad?: boolean;
}) {
  return (
    <section className={`d-card min-w-0 ${className}`}>
      {title && (
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-3.5">
          <h2 className="d-label">{title}</h2>
          {action}
        </header>
      )}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

/** The small "View all →" link in a card header. */
export function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="whitespace-nowrap font-mono text-[11.5px] text-[var(--muted)] no-underline transition-colors hover:text-[#1b1535]">
      {children}
    </Link>
  );
}

export function StatCard({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'good' | 'warn' | 'bad' }) {
  const color = tone === 'good' ? 'text-[#15803d]' : tone === 'warn' ? 'text-[#b45309]' : tone === 'bad' ? 'text-[#dc2626]' : 'text-[#1b1535]';
  return (
    <div className="d-card min-w-0 px-5 py-4">
      <p className="d-label truncate">{label}</p>
      <p className={`mt-3 truncate font-mono text-[26px] font-semibold leading-none tracking-tight tabular-nums ${color}`}>{value}</p>
      {sub && <p className="mt-2.5 text-[12px] leading-snug text-[#7d7797]">{sub}</p>}
    </div>
  );
}

export function Badge({ tone = 'gray', pulse = false, children }: { tone?: Tone; pulse?: boolean; children: React.ReactNode }) {
  return (
    <span className={`d-badge t-${tone}`}>
      <span className={`d-dot ${pulse ? 'd-pulse' : ''}`} aria-hidden="true" />
      {children}
    </span>
  );
}

export const STATE_TONE: Record<AgentState, Tone> = {
  waiting: 'gray',
  needs_rules: 'violet',
  needs_funds: 'yellow',
  ready: 'green',
  paused: 'red',
};

export function StatePill({ state }: { state: AgentState }) {
  return (
    <Badge tone={STATE_TONE[state]} pulse={state === 'waiting'}>
      {STATE_LABEL[state]}
    </Badge>
  );
}

export const PHASE: Record<string, { label: string; tone: Tone; pulse?: boolean }> = {
  awaiting_approval: { label: 'Needs approval', tone: 'amber' },
  awaiting_payment: { label: 'Awaiting payment', tone: 'gray', pulse: true },
  paid: { label: 'Issuing card', tone: 'yellow', pulse: true },
  ready: { label: 'Delivered', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  refund_pending: { label: 'Refunding', tone: 'blue', pulse: true },
  refunded: { label: 'Refunded', tone: 'blue' },
  rejected: { label: 'Rejected', tone: 'red' },
  expired: { label: 'Expired', tone: 'gray' },
};

export function OrderBadge({ phase }: { phase: string }) {
  const p = PHASE[phase] ?? { label: phase, tone: 'gray' as Tone };
  return (
    <Badge tone={p.tone} pulse={p.pulse}>
      {p.label}
    </Badge>
  );
}

/** Links that set one search parameter, for filtering a list. A colored dot marks each state. */
export function FilterChips({
  base,
  param,
  current,
  options,
  keep = {},
}: {
  base: string;
  param: string;
  current: string;
  options: { value: string; label: string; count?: number; tone?: Tone }[];
  keep?: Record<string, string | undefined>;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(keep)) if (v) qs.set(k, v);
        if (o.value !== 'all') qs.set(param, o.value);
        return (
          <Link key={o.value} href={`${base}${qs.size ? `?${qs}` : ''}`} aria-current={current === o.value ? 'true' : undefined} className="d-chip">
            {o.tone && <span className={`d-dot dot-${o.tone}`} aria-hidden="true" />}
            {o.label}
            {o.count !== undefined && <span className="count">{o.count}</span>}
          </Link>
        );
      })}
    </div>
  );
}

/** A GET search form that keeps the other filters. Works without scripts. */
export function SearchBox({ placeholder, value, hidden = {}, label }: { placeholder: string; value: string; hidden?: Record<string, string | undefined>; label: string }) {
  return (
    <form method="get" role="search" className="relative w-full sm:w-80">
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8d87a8]">
        <Icon name="lookup" className="h-3.5 w-3.5" />
      </span>
      <input name="q" defaultValue={value} className="d-input !pl-9" placeholder={placeholder} aria-label={label} />
    </form>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <p className="text-[15px] font-medium text-[#1b1535]">{title}</p>
      {children && <div className="mt-2 max-w-sm text-[13px] leading-relaxed text-[#7d7797]">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** The green outline button, as a link. */
export function ButtonLink({ href, children, icon = 'plus', variant = 'accent' }: { href: string; children: React.ReactNode; icon?: string | null; variant?: 'accent' | 'ghost' }) {
  return (
    <Link href={href} className={variant === 'accent' ? 'd-btn' : 'd-btn-ghost'}>
      {icon && <Icon name={icon} className="h-3.5 w-3.5" />}
      {children}
    </Link>
  );
}

/** A panel that slides over the page from the right. Closing is a link, so it works without scripts. */
export function DrawerShell({ title, sub, closeHref, children, footer }: { title: React.ReactNode; sub?: React.ReactNode; closeHref: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <Link href={closeHref} aria-label="Close" className="d-fade absolute inset-0 bg-[#1b1535]/25" />
      <div className="d-drawer relative flex h-full w-full max-w-[520px] flex-col border-l border-[var(--line)] bg-[#ffffff] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[#1b1535]">{title}</h2>
            {sub && <div className="mt-0.5 font-mono text-[11.5px] text-[var(--muted)]">{sub}</div>}
          </div>
          <Link href={closeHref} className="rounded-md p-1 text-[var(--muted)] hover:bg-[#f1edfa] hover:text-[#1b1535]" aria-label="Close">
            <Icon name="close" />
          </Link>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="border-t border-[var(--line)] px-6 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

/** A label above a value, for detail panels. */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-3">
      <p className="d-label !text-[10.5px]">{label}</p>
      <div className="mt-1.5 break-words text-[13.5px] text-[#1b1535]">{children}</div>
    </div>
  );
}

/** A switch drawn as on or off. The value it shows is a stored rule, so it is not a control. */
export function Switch({ on }: { on: boolean }) {
  return (
    <span className={`d-switch ${on ? 'is-on' : ''}`} aria-hidden="true">
      <span />
    </span>
  );
}

/** A ranked list with a bar under each row. The value is always printed, so nothing hides behind hover. */
export function RankBars({ rows }: { rows: { key: string; label: React.ReactNode; sub?: React.ReactNode; value: number; display: string }[] }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-4">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-[#1b1535]">
              {r.label}
              {r.sub && <span className="ml-2 text-[12px] text-[#7d7797]">{r.sub}</span>}
            </span>
            <span className="shrink-0 font-mono tabular-nums text-[#1b1535]">{r.display}</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-[#f1edfa]">
            <div className="h-full rounded-full bg-[#7c5ce8]" style={{ width: `${max > 0 ? Math.max(2, (r.value / max) * 100) : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One bar split by share, with a legend that prints every count. */
export function SegmentBar({ parts, label }: { parts: { key: string; label: string; value: number; dot: Tone }[]; label: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div>
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-[#f1edfa]" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => <div key={p.key} className={`dot-${p.dot} h-full`} style={{ flex: `${p.value} 1 0` }} title={`${p.label}: ${p.value}`} />)}
      </div>
      <ul className="mt-4 grid gap-x-6 gap-y-2.5 text-[13px] sm:grid-cols-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-[#3a3453]">
              <span className={`d-dot dot-${p.dot}`} aria-hidden="true" />
              {p.label}
            </span>
            <span className="font-mono tabular-nums text-[#1b1535]">
              {p.value}
              <span className="ml-2 text-[#7d7797]">{total ? Math.round((p.value / total) * 100) : 0}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A label and a value on one line, for settings-style lists. */
export function Row({ label, children, hint }: { label: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
      <div>
        <p className="text-[13px] text-[#3a3453]">{label}</p>
        {hint && <p className="mt-0.5 text-[12px] text-[#7d7797]">{hint}</p>}
      </div>
      <div className="min-w-0 break-all text-right font-mono text-[12.5px] text-[#1b1535]">{children}</div>
    </div>
  );
}
