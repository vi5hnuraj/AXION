import { AEVUM_CHAIN_ID } from '@axion402/core';
import { redirect } from 'next/navigation';
import LogoutButton from '@/app/components/LogoutButton';
import { Badge, Card, PageHeader, Row } from '@/app/components/dashboard/ui';
import { getDeployment } from '@/app/lib/deployment';
import { AEVUM_EXPLORER, issuerName, shortHex } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

function Address({ value }: { value: string | null }) {
  if (!value) return <span className="text-[#8d87a8]">not set</span>;
  return (
    <a href={`${AEVUM_EXPLORER}/address/${value}`} target="_blank" rel="noreferrer" className="text-[#6a49d8] no-underline hover:text-[#4c2fb8]" title={value}>
      {shortHex(value, 8, 6)} ↗
    </a>
  );
}

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/settings');
  const d = await getDeployment();

  return (
    <>
      <PageHeader title="Settings" sub="Your account, and what this deployment is wired to." />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Account">
          <div className="divide-y divide-[#e7e2f3]">
            <Row label="Username">{user.username}</Row>
            <Row label="Email">{user.email}</Row>
            <Row label="Member since">{new Date(user.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</Row>
            <Row label="Session" hint="Signed-in sessions last 30 days on this browser.">
              <LogoutButton className="d-btn-ghost" />
            </Row>
          </div>
        </Card>

        <Card title="Network">
          <div className="divide-y divide-[#e7e2f3]">
            <Row label="Chain">
              {d.chainId === AEVUM_CHAIN_ID ? 'Aevum' : d.chainId ? `chain ${d.chainId}` : 'not configured'}
              {d.chainId ? <span className="text-[#7d7797]"> · {d.chainId}</span> : null}
            </Row>
            <Row label="Service name" hint="The agent name agents read the API and escrow from.">
              {d.service ?? <span className="text-[#8d87a8]">not set</span>}
            </Row>
            <Row label="Escrow contract">
              <Address value={d.escrow} />
            </Row>
            <Row label="tUSD8 token">
              <Address value={d.usdc} />
            </Row>
            <Row label="Card issuer">
              <span className="inline-flex items-center gap-2">
                {issuerName(d.issuer)}
                <Badge tone={d.testMode ? 'green' : 'yellow'}>{d.testMode ? 'test mode' : 'live'}</Badge>
              </span>
            </Row>
            <Row label="Chain" hint="QDay Aevum testnet. Gas is tQDAY; payment is tUSD8.">
              {d.chainId}
            </Row>
          </div>
        </Card>
      </div>

      <p className="mt-6 text-[12px] leading-relaxed text-[#8d87a8]">
        Spending limits are not stored here. They live in each agent’s agent rules and are read live on every order, so this dashboard never holds a key that can change them.
      </p>
    </>
  );
}
