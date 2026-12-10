'use client';

import { useId, useRef, useState } from 'react';
import type { DayPoint } from '@/app/lib/agent-state';

const W = 720;

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

function longDay(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * Spend per day as a line over a soft fill. A crosshair snaps to the nearest day on hover, and the
 * arrow keys move it when the chart has focus.
 */
export default function SpendArea({ points, height = 200, label = 'Spend per day' }: { points: DayPoint[]; height?: number; label?: string }) {
  const gradient = `spend-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const H = height;
  const left = 4;
  const right = 4;
  const top = 16;
  const bottom = H - 4;
  const max = Math.max(0, ...points.map((p) => p.usd));
  const ceiling = max > 0 ? max * 1.2 : 1;
  const step = points.length > 1 ? (W - left - right) / (points.length - 1) : 0;
  const xy = points.map((p, i) => [left + i * step, bottom - (p.usd / ceiling) * (bottom - top)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = xy.length ? `${line} L${xy.at(-1)![0].toFixed(1)} ${bottom} L${xy[0]![0].toFixed(1)} ${bottom} Z` : '';
  const total = points.reduce((s, p) => s + p.usd, 0);
  const every = points.length > 16 ? Math.ceil(points.length / 8) : 2;

  function pick(clientX: number) {
    const box = svg.current?.getBoundingClientRect();
    if (!box || points.length === 0) return;
    const x = ((clientX - box.left) / box.width) * W;
    const i = step ? Math.round((x - left) / step) : 0;
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHover((h) => Math.max(0, Math.min(points.length - 1, (h ?? points.length - 1) + (e.key === 'ArrowRight' ? 1 : -1))));
    } else if (e.key === 'Escape') {
      setHover(null);
    }
  }

  const at = hover === null || !points[hover] ? null : { p: points[hover]!, x: xy[hover]![0], y: xy[hover]![1] };
  const xPct = at ? (at.x / W) * 100 : 0;
  const below = at ? at.y / H < 0.38 : false;

  return (
    <div className="@container">
      <div className="relative">
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full touch-none rounded outline-none focus-visible:ring-1 focus-visible:ring-[#7c5ce8]/40"
          role="img"
          aria-label={`${label}: ${points.length} days, ${money(total)} in total, peak ${money(max)} a day`}
          tabIndex={0}
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(points.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={onKey}
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#7c5ce8" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#7c5ce8" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75].map((f) => {
            const y = top + (bottom - top) * f;
            return <line key={f} x1={left} x2={W - right} y1={y} y2={y} stroke="#ece8f6" strokeDasharray="2 6" />;
          })}
          <line x1={left} x2={W - right} y1={bottom} y2={bottom} stroke="#e1dbf0" />
          {max > 0 && <path d={area} fill={`url(#${gradient})`} />}
          <path d={line} fill="none" stroke="#7c5ce8" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {at && <line x1={at.x} x2={at.x} y1={top - 8} y2={bottom} stroke="#c9c1e3" strokeWidth="1" />}
          {at && <circle cx={at.x} cy={at.y} r="4.5" fill="#ffffff" stroke="#7c5ce8" strokeWidth="2" />}
        </svg>
        {at && (
          <div
            className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-[#e1dbf0] bg-[#ffffff]/95 px-2.5 py-1.5 shadow-xl"
            style={{
              left: `${xPct}%`,
              top: `${(at.y / H) * 100}%`,
              transform: `translate(${xPct < 14 ? '0' : xPct > 86 ? '-100%' : '-50%'}, ${below ? '14px' : 'calc(-100% - 14px)'})`,
            }}
          >
            <p className="font-mono text-[13px] font-semibold text-[#1b1535]">{money(at.p.usd)}</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#6a6483]">
              <span className="inline-block h-0.5 w-2.5 rounded bg-[#7c5ce8]" aria-hidden="true" />
              {longDay(at.p.ts)} · {at.p.cards} card{at.p.cards === 1 ? '' : 's'}
            </p>
          </div>
        )}
      </div>
      <div className="relative mt-3 h-4 font-mono text-[10.5px] text-[#8d87a8]" aria-hidden="true">
        {points.map((p, i) => {
          if (i % every !== 0) return null;
          const pct = (xy[i]![0] / W) * 100;
          const minor = (i / every) % 2 === 1;
          return (
            <span
              key={p.day}
              className={`absolute top-0 whitespace-nowrap ${minor ? '@max-md:hidden' : ''}`}
              style={{ left: `${pct}%`, transform: `translateX(${i === 0 ? '0' : '-50%'})` }}
            >
              {p.day}
            </span>
          );
        })}
      </div>
      <p className="mt-3 font-mono text-[11px] text-[#7d7797]">
        Peak {money(max)} a day · {money(total)} in {points.length} days
      </p>
    </div>
  );
}
