import type { Metadata } from 'next';
import AgentPanel from '@/app/components/AgentPanel';
import { getDeployment } from '@/app/lib/deployment';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ name: string }> };

function decode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { name } = await params;
  return { title: decode(name) };
}

export default async function AgentPage({ params }: Params) {
  const { name } = await params;
  const d = await getDeployment();
  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <AgentPanel name={decode(name)} service={d.service} chainId={d.chainId} />
    </main>
  );
}
