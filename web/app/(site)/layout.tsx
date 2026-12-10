import Link from 'next/link';
import SiteHeader from '@/app/components/SiteHeader';
import { REPO_URL } from '@/app/lib/format';

/** The public site: landing page, agent lookup, demo shop, sign-in. The dashboard has its own shell. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <div className="flex-1">{children}</div>
      <footer className="mt-10 border-t border-[var(--line)]">
        <div className="mx-auto max-w-6xl px-6 py-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-lg font-semibold tracking-tight">
              Axion<span className="text-brand">402</span>
            </p>
            <nav className="flex flex-wrap gap-6 text-sm muted">
              <Link href="/#how" className="hover:text-[var(--fg)]">How it works</Link>
              <Link href="/agents" className="hover:text-[var(--fg)]">Agents</Link>
              <Link href="/demo-store" className="hover:text-[var(--fg)]">Demo shop</Link>
              <a href={REPO_URL} className="hover:text-[var(--fg)]" target="_blank" rel="noreferrer">GitHub</a>
            </nav>
          </div>
          <p className="mt-6 max-w-3xl text-xs leading-relaxed muted">
Built for Aevum Builder Challenge #1 on QDay Aevum (chain 44005). Cards are sandbox test cards and cannot be spent at real merchants.
          </p>
        </div>
      </footer>
    </div>
  );
}
