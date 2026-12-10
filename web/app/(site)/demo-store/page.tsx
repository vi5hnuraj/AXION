import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { SHOP_PRODUCTS, formatUsd } from '@axion402/core';
import CheckoutForm from '@/app/components/CheckoutForm';
import ReceiptsFeed from '@/app/components/ReceiptsFeed';
import { getDeployment } from '@/app/lib/deployment';
import { issuerLabel } from '@/app/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Demo shop' };

export default async function DemoStore() {
  const d = await getDeployment();
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  const checkoutUrl = `${local ? 'http' : 'https'}://${host}/api/shop/checkout`;
  const products = SHOP_PRODUCTS.map((p) => ({ sku: p.sku, name: p.name, price: formatUsd(p.priceCents) }));

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Demo shop</h1>
        <span className="rounded-full border border-amber-700/60 bg-amber-950/40 px-3 py-0.5 text-xs text-amber-200">
          Charges through {issuerLabel(d.issuer)}{d.testMode ? ' · test cards' : ''}
        </span>
      </div>
      <p className="mt-3 max-w-2xl text-zinc-300">
        Use an Axion402 test card to try checkout and see the issuer’s approval or decline in the receipts below.
        The agent’s checkout tool sends the test card directly to this shop.
      </p>

      <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((p) => (
          <div key={p.sku} className="panel p-5">
            <div className="text-sm muted">{p.name}</div>
            <div className="mt-1 text-2xl font-semibold">${p.price}</div>
            <div className="mt-2 font-mono text-xs muted">{p.sku}</div>
          </div>
        ))}
      </section>

      <section className="mt-10 grid gap-6 lg:grid-cols-2">
        <div className="panel min-w-0 p-5">
          <h2 className="font-semibold">For agents</h2>
          <p className="mt-2 text-sm muted">
            Buy the card for this shop’s host, then check out. The SDK refuses to send the card to any other host.
          </p>
          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="muted">Merchant host</dt>
              <dd className="font-mono">{host}</dd>
            </div>
            <div>
              <dt className="muted">Checkout endpoint</dt>
              <dd className="font-mono break-all">POST {checkoutUrl}</dd>
            </div>
          </dl>
          <p className="mt-4 text-sm muted">From the CLI:</p>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-[#f1eefb] p-3 text-xs"><code>{`npm run axion -- buy 12 --merchant ${host} --sku field-notebook
npm run axion -- checkout <order-id> ${checkoutUrl} field-notebook`}</code></pre>
          <p className="mt-4 text-sm muted">Or ask Claude Code, with the MCP server added:</p>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg bg-[#f1eefb] p-3 text-xs"><code>{`Buy the field notebook from ${host}.`}</code></pre>
        </div>

        <div className="panel min-w-0 p-5">
          <h2 className="font-semibold">Pay by hand</h2>
          <p className="mt-2 text-sm muted">
            Paste a test card from <code>npm run axion -- card &lt;order-id&gt;</code>. This shop charges only through{' '}
            {issuerLabel(d.issuer)}, and it keeps the last four digits only. Do not enter a real card.
          </p>
          <CheckoutForm products={products} />
        </div>
      </section>

      <section className="mt-10">
        <ReceiptsFeed products={products} />
      </section>
    </main>
  );
}
