export interface SpendChartProps {
  spentUsd: string;
  dailyCapUsd: string;
  remainingUsd: string;
  cardCapUsd: string;
  approveAboveUsd: string | null;
}

/** The agent's 24-hour spend against its daily cap, with the caps in effect. */
export default function SpendChart({ spentUsd, dailyCapUsd, remainingUsd, cardCapUsd, approveAboveUsd }: SpendChartProps) {
  const spent = Number(spentUsd);
  const cap = Number(dailyCapUsd);
  const pct = cap > 0 ? Math.min(100, (spent / cap) * 100) : 0;

  return (
    <section className="panel p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Last 24 hours</h2>
        <span className="text-sm muted">
          ${spentUsd} of ${dailyCapUsd}
        </span>
      </div>
      <div
        className="mt-3 h-3 overflow-hidden rounded-full bg-zinc-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={spent}
        aria-label="Spent against the daily cap"
      >
        <div className={`h-full rounded-full ${pct >= 100 ? 'bg-red-500' : 'bg-brand'}`} style={{ width: `${pct}%` }} />
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
        <div>
          <dt className="muted">Left today</dt>
          <dd className="mt-1 text-lg font-semibold">${remainingUsd}</dd>
        </div>
        <div>
          <dt className="muted">Most for one card</dt>
          <dd className="mt-1 text-lg font-semibold">${cardCapUsd}</dd>
        </div>
        <div>
          <dt className="muted">Approval needed above</dt>
          <dd className="mt-1 text-lg font-semibold">{approveAboveUsd ? `$${approveAboveUsd}` : 'never'}</dd>
        </div>
      </dl>
      <p className="mt-4 text-xs muted">Open orders count as spent, so two orders at once cannot both slip under the cap.</p>
    </section>
  );
}
