'use client';

import { useState } from 'react';
import type { ShopCheckoutView } from '@axion402/core';
import type { ApiErrorBody } from '@/app/lib/types';

export interface ShopProduct {
  sku: string;
  name: string;
  price: string;
}

/** A plain card form posting to the shop's checkout, for paying with a test card by hand. */
export default function CheckoutForm({ products }: { products: ShopProduct[] }) {
  const [sku, setSku] = useState(products[0]?.sku ?? '');
  const [pan, setPan] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    const m = /^(\d{1,2})\s*\/\s*(\d{2}|\d{4})$/.exec(expiry.trim());
    if (!m) {
      setResult({ ok: false, text: 'Expiry should look like 12/29.' });
      return;
    }
    const expYear = m[2]!.length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    setBusy(true);
    try {
      const res = await fetch('/api/shop/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sku,
          pan: pan.replace(/\s+/g, ''),
          cvv: cvv.trim(),
          exp_month: Number(m[1]),
          exp_year: expYear,
        }),
      });
      const body = (await res.json().catch(() => null)) as (ShopCheckoutView & ApiErrorBody) | null;
      if (res.ok && body && typeof body.approved === 'boolean') {
        setResult({
          ok: body.approved,
          text: body.approved ? `Approved: $${body.amount_usd}.` : `Declined: ${body.reason.replaceAll('_', ' ')}.`,
        });
        if (body.approved) {
          setPan('');
          setCvv('');
        }
      } else {
        setResult({ ok: false, text: body?.error?.message ?? `The shop answered ${res.status}.` });
      }
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Request failed.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-4 space-y-3" onSubmit={submit} autoComplete="off">
      <label className="block text-sm">
        <span className="muted">Item</span>
        <select className="field mt-1" value={sku} onChange={(e) => setSku(e.target.value)}>
          {products.map((p) => (
            <option key={p.sku} value={p.sku}>
              {p.name} (${p.price})
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        <span className="muted">Card number</span>
        <input
          className="field mt-1 font-mono"
          inputMode="numeric"
          placeholder="4111 1111 1111 1111"
          value={pan}
          onChange={(e) => setPan(e.target.value)}
          required
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm">
          <span className="muted">Expiry</span>
          <input className="field mt-1 font-mono" placeholder="12/29" value={expiry} onChange={(e) => setExpiry(e.target.value)} required />
        </label>
        <label className="block text-sm">
          <span className="muted">CVV</span>
          <input className="field mt-1 font-mono" inputMode="numeric" placeholder="123" value={cvv} onChange={(e) => setCvv(e.target.value)} required />
        </label>
      </div>
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? 'Charging…' : 'Pay'}
      </button>
      {result && <p className={`text-sm ${result.ok ? 'text-green-300' : 'text-red-300'}`}>{result.text}</p>}
    </form>
  );
}
