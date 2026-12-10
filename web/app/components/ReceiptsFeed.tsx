'use client';

import Link from 'next/link';
import { usePoll } from '@/app/lib/usePoll';
import { looksLikeEnsName, timeAgo } from '@/app/lib/format';
import type { ShopReceiptView } from '@/app/lib/types';
import type { ShopProduct } from './CheckoutForm';

/** The shop's recent charges, approved and declined, refreshed every few seconds. */
export default function ReceiptsFeed({ products }: { products: ShopProduct[] }) {
  const { data, error, loading } = usePoll<{ receipts: ShopReceiptView[] }>('/api/shop/receipts');
  const nameOf = (sku: string) => products.find((p) => p.sku === sku)?.name ?? sku;
  const receipts = data?.receipts ?? [];

  return (
    <div className="panel overflow-x-auto">
      <div className="px-5 pt-5">
        <h2 className="font-semibold">Recent charges</h2>
        <p className="mt-1 text-sm muted">Every charge this shop sent to the issuer, newest first.</p>
        {error && <p className="mt-2 text-sm text-red-300">{error.message}</p>}
      </div>
      {loading && !data ? (
        <p className="px-5 py-5 text-sm muted">Loading…</p>
      ) : receipts.length === 0 ? (
        <p className="px-5 py-5 text-sm muted">No charges yet.</p>
      ) : (
        <table className="data-table mt-3">
          <thead>
            <tr>
              <th>When</th>
              <th>Item</th>
              <th>Amount</th>
              <th>Card</th>
              <th>Buyer</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {receipts.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap muted" title={new Date(r.created_at).toLocaleString()}>
                  {timeAgo(r.created_at)}
                </td>
                <td>{nameOf(r.sku)}</td>
                <td className="font-mono">${r.amount_usd}</td>
                <td className="whitespace-nowrap font-mono">{r.card_last4 ? `···· ${r.card_last4}` : '—'}</td>
                <td>
                  {looksLikeEnsName(r.buyer) ? (
                    <Link className="link font-mono" href={`/agents/${encodeURIComponent(r.buyer)}`}>
                      {r.buyer}
                    </Link>
                  ) : (
                    <span className="muted">{r.buyer ?? 'by hand'}</span>
                  )}
                </td>
                <td>
                  <span className={r.approved ? 'text-green-300' : 'text-red-300'}>{r.approved ? 'Approved' : 'Declined'}</span>
                  {!r.approved && <div className="text-xs muted">{r.reason.replaceAll('_', ' ')}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
