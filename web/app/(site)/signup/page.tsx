import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import AuthForm from '@/app/components/AuthForm';
import { safeNext } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const metadata: Metadata = { title: 'Create an account' };
export const dynamic = 'force-dynamic';

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await getCurrentUser()) redirect(next);
  return (
    <main className="px-6 py-16 sm:py-24">
      <AuthForm mode="signup" next={next} />
    </main>
  );
}
