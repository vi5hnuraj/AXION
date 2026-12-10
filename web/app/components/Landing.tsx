import type { ReactNode } from 'react';

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="eyebrow">{children}</p>;
}

export function Section({ id, children, className = '' }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`mx-auto w-full max-w-6xl scroll-mt-20 px-6 py-16 sm:py-24 ${className}`}>
      {children}
    </section>
  );
}

export type Tone = 'violet' | 'fuchsia' | 'indigo' | 'night';

/** A tall gradient card with a label at the top and one big word at the bottom. */
export function GradientCard({ tone, label, big, children }: { tone: Tone; label: string; big: string; children: ReactNode }) {
  return (
    <div className={`grain g-${tone} flex min-h-[24rem] flex-col justify-between rounded-3xl p-7 text-[#1b1535]`}>
      <p className="text-xs uppercase tracking-widest text-[#1b1535]/60">{label}</p>
      <div>
        <p className="display text-5xl sm:text-6xl">{big}</p>
        <p className="mt-3 text-[0.95rem] leading-snug text-[#1b1535]/80">{children}</p>
      </div>
    </div>
  );
}

export interface TerminalLine {
  kind: 'cmd' | 'out';
  text: string;
}

/** A terminal window in a grainy frame. The last line gets a blinking caret. */
export function Terminal({ title, lines }: { title: string; lines: TerminalLine[] }) {
  return (
    <div className="grain g-mono rounded-[1.75rem] p-5 sm:p-10">
      <div className="overflow-hidden rounded-xl bg-[#171326] shadow-2xl shadow-[#2a1f5a]/25">
        <div className="flex items-center gap-2 bg-[#efeaf8] px-4 py-2.5">
          <span className="h-3 w-3 rounded-full bg-[#cfc7e3]" />
          <span className="h-3 w-3 rounded-full bg-[#cfc7e3]" />
          <span className="h-3 w-3 rounded-full bg-[#cfc7e3]" />
          <span className="ml-3 truncate font-mono text-xs text-[#4a4262]">{title}</span>
        </div>
        <pre className="min-h-[15rem] whitespace-pre-wrap px-5 py-5 font-mono text-[0.78rem] leading-6 [overflow-wrap:anywhere] sm:text-[0.8125rem]">
          {lines.map((l, i) => (
            <span key={i} className={l.kind === 'cmd' ? 'text-white' : 'text-[#a8a3b8]'}>
              {l.kind === 'cmd' && <span className="mr-2 text-violet-300">$</span>}
              {l.text}
              {'\n'}
            </span>
          ))}
          <span>
            <span className="mr-2 text-violet-300">$</span>
            <span className="caret" />
          </span>
        </pre>
      </div>
    </div>
  );
}

export interface FaqItem {
  q: string;
  a: ReactNode;
}

/** Questions that open and close without any script. */
export function FaqList({ items }: { items: FaqItem[] }) {
  return (
    <div className="faq">
      {items.map((item) => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <div className="max-w-3xl pb-6 pr-10 text-[0.95rem] leading-relaxed muted">{item.a}</div>
        </details>
      ))}
    </div>
  );
}
