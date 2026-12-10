'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Icon from '@/app/components/dashboard/Icon';

interface Item {
  href: string;
  label: string;
  icon: string;
}

const GROUPS: { label: string | null; items: Item[] }[] = [
  {
    label: null,
    items: [
      { href: '/dashboard', label: 'Overview', icon: 'overview' },
      { href: '/dashboard/agents', label: 'Agents', icon: 'agents' },
      { href: '/dashboard/orders', label: 'Orders', icon: 'orders' },
      { href: '/dashboard/approvals', label: 'Approvals', icon: 'approvals' },
      { href: '/dashboard/analytics', label: 'Analytics', icon: 'analytics' },
      { href: '/dashboard/merchants', label: 'Merchants', icon: 'merchants' },
    ],
  },
  {
    label: 'Developer',
    items: [{ href: '/dashboard/developers', label: 'Integration', icon: 'code' }],
  },
  {
    label: 'Administration',
    items: [
      { href: '/dashboard/audit', label: 'Audit log', icon: 'audit' },
      { href: '/dashboard/settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

function isActive(path: string, href: string): boolean {
  return href === '/dashboard' ? path === '/dashboard' : path === href || path.startsWith(`${href}/`);
}

export interface SidebarProps {
  username: string;
  email: string;
  approvals: number;
  footer: React.ReactNode;
}

function Wordmark() {
  return (
    <Link href="/" className="flex items-center gap-2.5 no-underline">
      <img src="/axion402-symbol.png" width={28} height={28} alt="" className="rounded-md" />
      <span className="text-[15px] font-semibold tracking-tight text-[#1b1535]">
        Axion<span className="text-[#6a49d8]">402</span>
      </span>
    </Link>
  );
}

/** The dashboard's navigation: a column on wide screens, a top bar with a scrolling strip on narrow ones. */
export default function Sidebar({ username, email, approvals, footer }: SidebarProps) {
  const path = usePathname() ?? '/dashboard';
  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-[228px] shrink-0 flex-col border-r border-[#e7e2f3] bg-[#ffffff] lg:flex">
        <div className="px-5 pb-4 pt-5">
          <Wordmark />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-[#e1dbf0] bg-[#ffffff] px-2 py-1 font-mono text-[10.5px] uppercase tracking-wider text-[#6a6483]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#16a34a]" />
            Aevum · test cards
          </span>
        </div>
        <nav className="scroll-thin flex-1 overflow-y-auto px-3 pb-4" aria-label="Dashboard">
          {GROUPS.map((group) => (
            <div key={group.label ?? 'main'} className={group.label ? 'mt-6' : ''}>
              {group.label && <p className="mb-1.5 px-3 font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[#8d87a8]">{group.label}</p>}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const active = isActive(path, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={`flex items-center gap-3 rounded-md px-3 py-[7px] text-[13.5px] no-underline transition-colors ${
                          active ? 'bg-[#f7f5fc] text-[#1b1535]' : 'text-[#4e4868] hover:bg-[#ffffff] hover:text-[#1b1535]'
                        }`}
                      >
                        <span className={active ? 'text-[#1b1535]' : 'text-[#7d7797]'}>
                          <Icon name={item.icon} />
                        </span>
                        <span className="flex-1">{item.label}</span>
                        {item.href === '/dashboard/approvals' && approvals > 0 && (
                          <span className="rounded border border-[#f97316]/35 bg-[#ea580c]/10 px-1.5 font-mono text-[10.5px] font-semibold text-[#c2410c]">{approvals}</span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-t border-[#e7e2f3] p-4">
          <div className="flex items-center gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#e1dbf0] bg-[#f7f5fc] font-mono text-[12px] font-semibold text-[#3a3453]">
              {username.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-[#1b1535]">{username}</p>
              <p className="truncate text-[11.5px] text-[#7d7797]">{email}</p>
            </div>
          </div>
          <div className="mt-3">{footer}</div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-[#e7e2f3] bg-[#ffffff]/95 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Wordmark />
          <span className="font-mono text-[11px] text-[#6a6483]">{username}</span>
        </div>
        <nav className="scroll-thin flex gap-1 overflow-x-auto px-3 pb-2.5" aria-label="Dashboard">
          {GROUPS.flatMap((g) => g.items).map((item) => {
            const active = isActive(path, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] no-underline ${active ? 'bg-[#f7f5fc] text-[#1b1535]' : 'text-[#4e4868]'}`}
              >
                {item.label}
                {item.href === '/dashboard/approvals' && approvals > 0 ? ` (${approvals})` : ''}
              </Link>
            );
          })}
        </nav>
      </header>
    </>
  );
}
