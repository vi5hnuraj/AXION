import { redirect } from 'next/navigation';
import CopyButton from '@/app/components/dashboard/CopyButton';
import Icon from '@/app/components/dashboard/Icon';
import { ButtonLink, Card, PageHeader } from '@/app/components/dashboard/ui';
import { REPO_URL } from '@/app/lib/format';
import { siteOrigin } from '@/app/lib/origin';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

function Snippet({ label, code }: { label: string; code: string }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="d-label !text-[10.5px]">{label}</p>
        <CopyButton value={code} />
      </div>
      <pre className="d-code scroll-thin overflow-x-auto whitespace-pre p-3.5 text-[12.5px]">{code}</pre>
    </div>
  );
}

const ENDPOINTS: [string, string, string, string][] = [
  ['GET', '/v1/health', 'none', 'Chain, escrow, tUSD8 token and card issuer'],
  ['GET', '/v1/agents/<name>', 'none', 'An agent’s live rules, orders and decisions'],
  ['GET', '/v1/budget', 'agent', 'Caps and what is left today'],
  ['POST', '/v1/orders', 'agent', 'Ask for a card; returns an escrow quote'],
  ['POST', '/v1/orders/<id>/confirm', 'agent', 'Report the escrow payment'],
  ['GET', '/v1/orders/<id>/card', 'agent', 'Card details once delivered'],
  ['POST', '/v1/orders/<id>/approval', 'approver', 'Approve or reject a held order'],
];

export default async function DevelopersPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/dashboard/developers');
  const origin = await siteOrigin();
  const skill = `${origin}/skill.md`;

  return (
    <>
      <PageHeader
        title="Integration"
        sub="The agent skill, the command line, the MCP server for Claude Code, and the HTTP API behind them."
        action={<ButtonLink href="/dashboard/agents?new=1">New agent</ButtonLink>}
      />

      <div className="space-y-4">
        <Card title="Agent skill">
          <p className="text-[13px] leading-relaxed text-[#4e4868]">
            Hand this link to Claude Code, or any agent with a terminal. It walks the agent through setup, buying and the rules it has to follow. The one-liner you get when you
            create an agent already points at it.
          </p>
          <div className="d-code mt-4 flex flex-wrap items-center gap-3 p-3">
            <Icon name="link" className="h-4 w-4 text-[#6a49d8]" />
            <p className="min-w-0 flex-1 break-all text-[13px] text-[#1b1535]">{skill}</p>
            <CopyButton value={skill} />
            <a href="/skill.md" target="_blank" rel="noreferrer" className="d-btn-ghost !px-2 !py-1 !text-[11.5px]">
              Open
              <Icon name="external" className="h-3 w-3" />
            </a>
          </div>
        </Card>

        <div className="grid gap-4 xl:grid-cols-2">
          <Card title="Command line">
            <div className="space-y-4">
              <Snippet label="Install" code={`git clone ${REPO_URL}\ncd AXION && npm install`} />
              <Snippet label="Link the agent (setup code from New agent)" code={`npm run axion -- onboard --claim <setup code> --url ${origin}`} />
              <Snippet label="Check the budget" code="npm run axion -- balance" />
              <Snippet label="Buy a card for a shop" code={`npm run axion -- buy 0.50 --merchant ${new URL(origin).host} --sku sticker-pack`} />
            </div>
          </Card>

          <Card title="MCP server for Claude Code">
            <div className="space-y-4">
              <Snippet label="Add the server" code="claude mcp add axion402 -- npx tsx <path to AXION>/sdk/src/cli.ts mcp" />
              <div>
                <p className="d-label mb-2 !text-[10.5px]">Tools it gives the agent</p>
                <ul className="divide-y divide-[#e7e2f3] rounded-lg border border-[#e7e2f3]">
                  {[
                    ['axion_budget', 'caps and what is left today'],
                    ['axion_buy_card', 'pays the escrow and returns a masked card'],
                    ['axion_checkout', 'pays a shop without showing the number to the model'],
                    ['axion_order_status', 'where an order is'],
                    ['axion_card_details', 'full card, for shops without an API'],
                  ].map(([name, what]) => (
                    <li key={name} className="flex flex-wrap items-baseline justify-between gap-2 px-3.5 py-2.5">
                      <span className="font-mono text-[12.5px] text-[#6a49d8]">{name}</span>
                      <span className="text-[12px] text-[#6a6483]">{what}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>
        </div>

        <Card title="HTTP API" pad={false}>
          <div className="overflow-x-auto">
            <table className="d-table min-w-[720px]">
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Path</th>
                  <th>Signed by</th>
                  <th>What it does</th>
                </tr>
              </thead>
              <tbody>
                {ENDPOINTS.map(([method, path, auth, what]) => (
                  <tr key={`${method} ${path}`}>
                    <td>
                      <span className={`d-badge ${method === 'GET' ? 't-blue' : 't-green'}`}>{method}</span>
                    </td>
                    <td className="font-mono text-[12.5px] text-[#1b1535]">{path}</td>
                    <td className="font-mono text-[12px] text-[#6a6483]">{auth}</td>
                    <td className="text-[13px] text-[#4e4868]">{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-[#e7e2f3] px-5 py-3 text-[12px] leading-relaxed text-[#7d7797]">
            Agent requests are signed by the agent wallet over the service name, method, path, time and body. The SDK does this for you; each signature works once.
          </p>
        </Card>
      </div>
    </>
  );
}
