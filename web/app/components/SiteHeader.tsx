import Link from 'next/link';
import LogoutButton from '@/app/components/LogoutButton';
import { REPO_URL } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export default async function SiteHeader() {
  const user = await getCurrentUser();
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--bg)]/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-6 py-3.5">
        <Link href="/" className="flex items-center gap-2.5 leading-none no-underline">
          <img src="/axion402-symbol.png" width={36} height={36} alt="" className="rounded-lg" />
          <span>
            <span className="block text-xl font-semibold tracking-tight">
              Axion<span className="text-brand">402</span>
            </span>
            <span className="mt-1 block font-mono text-[0.65rem] text-[var(--muted)]">
              Cards for agents.
            </span>
          </span>
        </Link>
        <nav className="order-3 flex w-full items-center gap-6 text-sm text-zinc-300 md:order-none md:w-auto md:flex-1">
          <Link href="/#how" className="hover:text-[var(--fg)]">How it works</Link>
          <Link href="/demo-store" className="hover:text-[var(--fg)]">Demo shop</Link>
          <a href={REPO_URL} className="hover:text-[var(--fg)]" target="_blank" rel="noreferrer">GitHub</a>
        </nav>
        <div className="ml-auto flex items-center gap-3 md:ml-0">
          <span className="rounded-full border border-amber-700/60 bg-amber-950/40 px-3 py-1 text-xs text-amber-200">
            <span className="hidden lg:inline">Aevum Builder Challenge #1 · testnet</span>
            <span className="lg:hidden">Testnet</span>
          </span>
          {user ? (
            <>
              <span className="hidden text-sm text-zinc-300 xl:inline">
                Signed in as <span className="font-medium text-[var(--fg)]">{user.username}</span>
              </span>
              <Link href="/dashboard" className="btn btn-light !px-4 !py-1.5 !text-sm">Dashboard</Link>
              <LogoutButton />
            </>
          ) : (
            <>
              <Link href="/login" className="px-1 text-sm text-zinc-300 no-underline hover:text-[var(--fg)]">Log in</Link>
              <Link href="/signup" className="btn btn-light !px-4 !py-1.5 !text-sm">Sign up</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
