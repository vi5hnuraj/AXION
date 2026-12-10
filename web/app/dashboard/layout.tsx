import './dashboard.css';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getContext, listAgents } from '@axion402/backend';
import LogoutButton from '@/app/components/LogoutButton';
import Sidebar from '@/app/components/dashboard/Sidebar';
import { accountOrders } from '@/app/lib/dashboard';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard');

  let approvals = 0;
  try {
    const ctx = await getContext();
    const orders = await accountOrders(ctx, await listAgents(ctx, user.id), 50);
    approvals = orders.filter((o) => o.phase === 'awaiting_approval').length;
  } catch {
    approvals = 0;
  }

  return (
    <div className="dash flex min-h-screen flex-col lg:flex-row">
      <Sidebar
        username={user.username}
        email={user.email}
        approvals={approvals}
        footer={<LogoutButton className="d-btn-ghost w-full !justify-start !text-[12px]" />}
      />
      <div className="relative isolate flex min-w-0 flex-1 flex-col">
        <div aria-hidden="true" className="hero-bg pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 opacity-70 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pb-16 pt-7 sm:px-8 lg:px-10 lg:pt-9">{children}</main>
      </div>
    </div>
  );
}
