import type { Metadata } from 'next';
import Link from 'next/link';
import AgentLookup from '@/app/components/AgentLookup';
import { getDeployment } from '@/app/lib/deployment';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Agents' };

const RULES: Array<[string, string]> = [
  ['wallet', 'The agent’s address. Every request must be signed by it.'],
  ['per-order cap', 'Most tUSD8 for one purchase. Enforced in AevumPay on-chain.'],
  ['daily cap', 'Most tUSD8 in 24 hours, open orders included. Enforced in AevumPay.'],
  ['approve above', 'Orders above this wait for the approver’s signature. Optional.'],
  ['approver', 'The address allowed to approve. Never the agent itself.'],
  ['merchant list', 'Checkout hosts the agent may buy from. Empty means any shop.'],
  ['state', 'active or revoked. A revoked agent cannot pay.'],
];

export default async function AgentsPage() {
  const d = await getDeployment();

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="text-3xl font-bold tracking-tight">Agents</h1>
      <p className="mt-3 max-w-2xl text-zinc-300">
        Look up any agent by its name. The page reads the agent’s rules and its orders from this server, live.
        Anyone can look an agent up. Only the owner can change its rules, and the contract enforces the caps.
      </p>
      <div className="mt-6">
        <AgentLookup initial={d.demoAgent} />
      </div>
      {d.demoAgent && (
        <p className="mt-3 text-sm muted">
          Or open the demo agent,{' '}
          <Link className="link font-mono" href={`/agents/${encodeURIComponent(d.demoAgent)}`}>
            {d.demoAgent}
          </Link>
          .
        </p>
      )}

      <section className="mt-14">
        <h2 className="text-xl font-semibold">Set up an agent</h2>
        <ol className="mt-4 list-decimal space-y-4 pl-5 text-sm text-zinc-300">
          <li>
            Give the agent its own wallet. It prints the address:
            <pre className="panel mt-2 overflow-x-auto p-3"><code>npm run axion -- init</code></pre>
          </li>
          <li>
            Create the agent in the dashboard, name it, and set its per-order cap and daily cap. The dashboard shows a
            one-time setup code. The agent signs that code with its wallet, which links the wallet to the row:
            <pre className="panel mt-2 overflow-x-auto p-3"><code>npm run axion -- onboard --claim &lt;setup code&gt; --url &lt;this site&gt;</code></pre>
          </li>
          <li>
            Fund the wallet with tUSD8 and a little tQDAY for gas, then enroll the same caps on-chain:
            <pre className="panel mt-2 overflow-x-auto p-3"><code>npm run deploy:aevum</code></pre>
          </li>
          <li>
            Check the wallet and the budget, then buy a mock card:
            <pre className="panel mt-2 overflow-x-auto p-3"><code>npm run axion -- balance{'\n'}npm run axion -- buy 2.00 --merchant shop.test</code></pre>
          </li>
        </ol>
      </section>

      <section className="mt-14">
        <h2 className="text-xl font-semibold">Rules</h2>
        <p className="mt-2 text-sm muted">
          A missing rule refuses the order. The per-order and daily caps are also set in the AevumPay contract, so a
          payment over a cap reverts on-chain.
        </p>
        <div className="panel mt-4 overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Record</th>
                <th>Meaning</th>
              </tr>
            </thead>
            <tbody>
              {RULES.map(([key, meaning]) => (
                <tr key={key}>
                  <td className="whitespace-nowrap font-mono">{key}</td>
                  <td className="text-zinc-300">{meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
