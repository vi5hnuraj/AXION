import Link from 'next/link';
import { Eyebrow, FaqList, GradientCard, Section, Terminal, type FaqItem, type TerminalLine } from '@/app/components/Landing';
import { getDeployment } from '@/app/lib/deployment';
import { ENS_APP_URL, REPO_URL, explorerFor, issuerLabel, shortHex } from '@/app/lib/format';
import { getCurrentUser } from '@/app/lib/session';

export const dynamic = 'force-dynamic';

const BUILT_WITH = ['QDay Aevum', 'tUSD8', 'Solidity', 'EIP-712', 'MCP'];

const STEPS = [
  ['Ask', 'The agent signs a request with its own wallet. No API keys: the server checks the signature against the agent wallet it enrolled.'],
  ['Check', 'The server reads the agent’s caps, and its approval threshold. It refuses, waits for the owner’s approver, or answers 402 Payment Required with an invoice the seller signs, valid for five minutes.'],
  ['Pay', 'The agent pays the invoice in tUSD8. The contract checks the agent’s per-order and daily caps before it takes the money.'],
] as const;

const ORDER_PROGRESS: TerminalLine[] = [
  { kind: 'out', text: '· order 0x06171270… awaiting_payment' },
  { kind: 'out', text: '· approving the escrow to take tUSD8 (once)' },
  { kind: 'out', text: '· paying 12.00 tUSD8 into escrow' },
  { kind: 'out', text: '· order paid' },
  { kind: 'out', text: '· order ready' },
];

export default async function Home() {
  const [d, user] = await Promise.all([getDeployment(), getCurrentUser()]);
  const explorer = explorerFor(d.chainId);
  const fulfillment = issuerLabel(d.issuer).replace(/^the /, '');
  const steps = [
    ...STEPS,
    ['Issue', 'After payment, the server rechecks the current rules. It settles escrow after the test card is issued, or refunds a blocked order.'],
    ['Spend', 'The agent sends the test card to the demo shop and reads the approval or decline in its receipt.'],
  ];
  const terminal: TerminalLine[] = [
    { kind: 'cmd', text: 'npm run axion -- link shopper.alice.eth' },
    { kind: 'cmd', text: 'npm run axion -- buy 12 --merchant localhost:3100 --sku field-notebook' },
    ...ORDER_PROGRESS,
  ];

  const faq: FaqItem[] = [
    {
      q: 'Is this real money?',
      a: (
        <>
          No. It runs on Aevum, a test network, and the cards come from {issuerLabel(d.issuer)}. They are test cards and cannot be
          spent at real merchants. The issuer sits behind an adapter, which is where a real card program would plug in.
        </>
      ),
    },
    {
      q: 'What stops an agent from raising its own limit?',
      a: 'The limits live in two places. The server reads them from the agent row the owner created, and the contract holds the same per-order and daily caps. AevumPay checks the caps on every payment, so the agent cannot raise them by calling the contract itself. The owner can revoke the agent, and new payments stop at once.',
    },
    {
      q: 'What if the card cannot be issued, or the owner revokes the agent mid-order?',
      a: 'The server rechecks the agent after the payment lands. If the agent was revoked, a cap now blocks the order, or the issuer fails three times, the contract refunds the agent on-chain. If our server disappears, the agent can reclaim the funds itself 30 minutes after payment.',
    },
    {
      q: 'Does the model see the card details?',
      a: 'Not through checkout. The buy tool returns only the last four digits. The checkout tool sends the test card directly to the host named on the order, rejects redirects and returns the shop’s receipt. A separate MCP tool can reveal the details for shops without an API, and the model has to call it on purpose.',
    },
    {
      q: 'What can the agent pay with?',
      a: 'Only tUSD8 on QDay Aevum. Gas for the payment is tQDAY, which the faucet gives out. There is no swap on Aevum, so the agent must hold enough tUSD8 before it pays.',
    },
    {
      q: 'Can an agent buy gift cards?',
      a: 'Yes. Voucher orders follow the same escrow and cap checks as card orders. With the paid-access rail the agent also gets a signed token for a gated receipt.',
    },
    {
      q: 'What is the account on this site for?',
      a: 'Accounts are a simple login for the website: a username, an email and a password. Agents do not use them. An agent signs every request with its wallet, and agent pages are public reads of public agent rules.',
    },
    {
      q: 'How do I use it from Claude Code?',
      a: (
        <>
          Give the agent a wallet and an agent name (see <Link className="link" href={user ? '/dashboard/agents?new=1' : '/signup'}>setting up an agent</Link>), then run{' '}
          <code className="rounded bg-[#efeaf8] px-1.5 py-0.5 font-mono text-xs text-[#3b2f77]">
            claude mcp add axion402 -- npx tsx ./sdk/src/cli.ts mcp
          </code>
          .
        </>
      ),
    },
  ];

  return (
    <main className="grid-lines overflow-x-clip">
      {/* Hero */}
      <section className="mx-auto w-full max-w-[88rem] px-3 pt-3 sm:px-6 sm:pt-6">
        <div className="hero-bg hero-edge grain flex min-h-[36rem] flex-col items-center justify-between rounded-[1.75rem] px-5 pb-8 pt-14 text-center sm:min-h-[40rem] sm:rounded-[2.25rem] sm:px-6 sm:pb-10 sm:pt-20 lg:min-h-[44rem]">
          <div className="flex flex-col items-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-[#cfc6f0] bg-white/60 px-4 py-1.5 text-xs text-[#3b2f77] backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
              Aevum Builder Challenge #1 · QDay Aevum testnet
            </p>
            <h1 className="display mt-8 max-w-4xl text-4xl text-[#1b1535] sm:text-5xl lg:text-[4rem]">
              Fund your agent’s checkout <em>with crypto.</em>
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-[#3f3860] sm:text-lg">
              Axion402 uses the agent’s crypto to fund a virtual test card for a card-only checkout.{' '}
              The owner sets the caps on-chain and in the app, and the escrow returns the payment if a rule blocks delivery.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              {user ? (
                <Link href="/dashboard" className="btn btn-light">Open dashboard</Link>
              ) : (
                <Link href="/signup" className="btn btn-light">Sign up</Link>
              )}
            </div>
            <p className="mt-6 max-w-xl text-xs leading-relaxed text-[#7a4a0d]">
              {`Test cards only. Cards come from ${issuerLabel(d.issuer)} and cannot be spent at real merchants.`}
            </p>
          </div>
          <div className="mt-16 w-full">
            <p className="text-[0.7rem] uppercase tracking-[0.18em] text-[#6a6290]">Built with</p>
            <ul className="mt-4 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-lg font-semibold tracking-tight text-[#1b1535]/45 sm:gap-x-12 sm:text-xl">
              {[...BUILT_WITH, fulfillment].map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="mx-auto -mt-4 w-full max-w-6xl px-6 sm:-mt-6" aria-label="How an order is funded">
        <dl className="funding-strip relative z-10 grid overflow-hidden rounded-2xl border border-[var(--line)] bg-white sm:grid-cols-3">
          <div className="px-5 py-4 sm:px-6">
            <dt className="text-sm font-semibold">Wallet funding</dt>
            <dd className="mt-1 text-sm muted">The agent pays in tUSD8 from its own wallet. There is no swap on Aevum.</dd>
          </div>
          <div className="border-t border-[var(--line)] px-5 py-4 sm:border-l sm:border-t-0 sm:px-6">
            <dt className="text-sm font-semibold">Owner’s rules</dt>
            <dd className="mt-1 text-sm muted">Caps and allowed shops are checked before issuance.</dd>
          </div>
          <div className="border-t border-[var(--line)] px-5 py-4 sm:border-l sm:border-t-0 sm:px-6">
            <dt className="text-sm font-semibold">Checkout proof</dt>
            <dd className="mt-1 text-sm muted">
              <Link href="/demo-store" className="link">See the demo shop and receipts</Link>
            </dd>
          </div>
        </dl>
      </section>

      {/* What it is */}
      <Section>
        <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.05fr]">
          <div className="min-w-0">
            <Eyebrow>What Axion402 is</Eyebrow>
            <h2 className="display mt-5 text-4xl sm:text-5xl">
              A real checkout for an agent, <em>with a real budget.</em>
            </h2>
            <p className="mt-6 max-w-lg leading-relaxed muted">
              An agent that holds crypto cannot use a website that only takes cards. Axion402 gives it a test card capped at the order amount, after checking the owner’s rules. If issuance fails, the money goes back.
            </p>
          </div>
          <div className="min-w-0">
            <div className="grain g-fuchsia rounded-3xl p-6 sm:p-10">
              <div className="mx-auto max-w-md rounded-2xl bg-white p-4 text-[#170f2c] shadow-2xl shadow-[#3b2278]/25">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e6e0f2] px-3 py-2.5 text-sm">
                  <span>
                    Buy the $12 field notebook
                    <span className="caret ml-0.5" style={{ background: '#170f2c' }} />
                  </span>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#170f2c] text-white" aria-hidden>↑</span>
                </div>
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#e6e0f2] px-2.5 py-1 text-xs text-[#4a4262]">
                  Rules read from the agent row <span className="text-violet-600">✓</span>
                </p>
                <p className="mt-4 text-sm font-medium">Axion402 working now</p>
                <ul className="mt-2 divide-y divide-[#eee9f6] text-sm">
                  {[
                    ['Rules', 'card cap $20 · daily cap $50', true],
                    ['Quote', '12.00 tUSD8 · valid 5 min', true],
                    ['Escrow', 'waiting for the payment', false],
                    ['Card', 'test card, exact amount', false],
                  ].map(([name, note, done]) => (
                    <li key={String(name)} className="flex items-center justify-between gap-3 py-2">
                      <span>
                        <span className="font-medium">{name}</span>{' '}
                        <span className="font-mono text-xs text-[#6b6480]">{note}</span>
                      </span>
                      <span className={done ? 'text-violet-600' : 'text-[#b9b1cf]'}>{done ? '✓' : '●'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="mt-3 text-center text-xs muted">Illustration: a sample order for shopper.alice.eth.</p>
          </div>
        </div>
      </Section>

      {/* Why it is different */}
      <Section>
        <Eyebrow>Why it is different</Eyebrow>
        <h2 className="display mt-5 max-w-3xl text-4xl sm:text-5xl">
          Spend with a <em>safety net.</em>
        </h2>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <GradientCard tone="violet" label="The rules" big="Caps">
Per-order cap, daily cap, approve-above, merchant allowlist, a velocity limit and an on-chain kill switch. Written by the owner, read live on every order.
          </GradientCard>
          <GradientCard tone="indigo" label="The money" big="Escrow">
            The contract takes the quoted tUSD8 from the named agent, once. It releases funds after issuance. Unsettled payments can be reclaimed after 30 minutes.
          </GradientCard>
          <GradientCard tone="fuchsia" label="The checkout" big="Direct">
            The SDK sends the test card straight to the named shop and returns its receipt.
          </GradientCard>
          <GradientCard tone="night" label="The gas" big="tQDAY">
            Gas comes from the QDay faucet, so a demo never runs out. Payment is tUSD8 only.
          </GradientCard>
        </div>
      </Section>

      {/* How an order works */}
      <Section id="how">
        <Eyebrow>How an order works</Eyebrow>
        <h2 className="display mt-5 max-w-3xl text-4xl sm:text-5xl">
          One order, <em>five steps.</em>
        </h2>
        <ol className="mt-12 grid gap-px overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2 lg:grid-cols-5">
          {steps.map(([title, body], i) => (
            <li key={title} className="bg-[var(--bg)] p-6">
              <span className="font-mono text-sm text-violet-600">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="mt-6 text-xl font-medium">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed muted">{body}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* For agents */}
      <Section>
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
          <div className="min-w-0">
            <Terminal title="agent@laptop: ~ — zsh" lines={terminal} />
          </div>
          <div className="min-w-0">
            <Eyebrow>The agent experience</Eyebrow>
            <h2 className="display mt-5 text-4xl sm:text-5xl">
              Works where your agent <em>already lives.</em>
            </h2>
            <p className="mt-6 max-w-lg leading-relaxed muted">
              Use the CLI or MCP to check the budget, buy a card or reward, and track the order. Progress is saved locally so a stopped purchase can resume without paying twice.
            </p>
            <pre className="panel mt-6 overflow-x-auto p-4 text-sm"><code>claude mcp add axion402 -- npx tsx ./sdk/src/cli.ts mcp</code></pre>
            <p className="mt-3 text-xs leading-relaxed muted">
              <code>axion_budget</code> · <code>axion_buy_card</code> · <code>axion_checkout</code> · <code>axion_order_status</code> ·{' '}
              <code>axion_card_details</code>
            </p>
          </div>
        </div>
      </Section>

      {/* This deployment */}
      <Section>
        <Eyebrow>This deployment</Eyebrow>
        <h2 className="display mt-5 max-w-3xl text-4xl sm:text-5xl">
          What this server is <em>running right now.</em>
        </h2>
        <p className="mt-4 text-sm muted">Read from the server’s configuration when this page loaded.</p>
        {!d.configured ? (
          <p className="panel mt-8 p-5 text-sm text-red-300">The server is not configured yet.</p>
        ) : (
          <dl className="panel mt-8 grid gap-x-8 gap-y-4 p-6 text-sm sm:grid-cols-[max-content_1fr]">
            <dt className="muted">Chain</dt>
            <dd>
              QDay Aevum testnet · {d.chainId}{' '}
              {explorer && <a className="link" href={explorer} target="_blank" rel="noreferrer">explorer</a>}
            </dd>
            <dt className="muted">Service name</dt>
            <dd>
              <a className="link font-mono" href={`/dashboard/agents`} target="_blank" rel="noreferrer">{d.service}</a>
              <span className="muted"> (the name that labels this deployment to the agent)</span>
            </dd>
            <dt className="muted">Escrow contract</dt>
            <dd className="break-all font-mono">
              {d.escrow ? (
                explorer ? (
                  <a className="link" href={`${explorer}/address/${d.escrow}`} target="_blank" rel="noreferrer">{d.escrow}</a>
                ) : (
                  d.escrow
                )
              ) : (
                <span className="font-sans muted">not deployed yet</span>
              )}
            </dd>
            <dt className="muted">Payment token</dt>
            <dd className="font-mono">{d.usdc ? shortHex(d.usdc) : '—'} <span className="font-sans muted">(tUSD8)</span></dd>
            <dt className="muted">Card issuer</dt>
            <dd>
              {fulfillment} {d.testMode && <span className="muted">(test cards)</span>}
            </dd>
          </dl>
        )}
      </Section>

      {/* Call to action */}
      <section className="mx-auto w-full max-w-6xl px-6 pb-4">
        <div className="hero-bg grain rounded-[2rem] px-6 py-20 text-center text-[#1b1535] sm:py-24">
          <h2 className="display mx-auto max-w-3xl text-4xl sm:text-5xl">
            Give your agent a budget <em>you control.</em>
          </h2>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            {user ? (
              <Link href="/dashboard" className="btn btn-light">Open dashboard</Link>
            ) : (
              <Link href="/signup" className="btn btn-light">Sign up</Link>
            )}
            <a href={REPO_URL} className="btn btn-glass" target="_blank" rel="noreferrer">Code on GitHub</a>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <Section>
        <h2 className="display text-4xl sm:text-5xl">FAQs</h2>
        <div className="mx-auto mt-10 max-w-3xl">
          <FaqList items={faq} />
        </div>
      </Section>
    </main>
  );
}
