import { AxionError, ShopCheckoutBody, findShopProduct, formatUsd, type ShopCheckoutView } from '@axion402/core';
import type { AppContext } from './context';

/**
 * The demo shop's checkout: charges a card through the issuer's simulator, the way a merchant's
 * payment processor would, and keeps a receipt with the last four digits only.
 */
export async function shopCheckout(ctx: AppContext, raw: unknown): Promise<ShopCheckoutView> {
  const body = ShopCheckoutBody.parse(raw);
  const product = findShopProduct(body.sku);
  if (!product) throw new AxionError('not_found', `No product ${body.sku}`);
  const result = await ctx.issuer.simulateCharge({
    pan: body.pan,
    cvv: body.cvv,
    expMonth: body.exp_month,
    expYear: body.exp_year,
    amountCents: product.priceCents,
    descriptor: 'AXION402 DEMO SHOP',
  });
  await ctx.db.execute({
    sql: 'INSERT INTO shop_receipts (sku, amount_cents, approved, reason, card_last4, buyer, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    args: [product.sku, product.priceCents, result.approved ? 1 : 0, result.reason, body.pan.slice(-4), body.buyer ?? null, ctx.now()],
  });
  return {
    approved: result.approved,
    reason: result.reason,
    sku: product.sku,
    amount_usd: formatUsd(product.priceCents),
    issuer: ctx.issuer.name,
    test_mode: ctx.issuer.testMode,
  };
}

export interface ShopReceipt {
  id: number;
  sku: string;
  amount_usd: string;
  approved: boolean;
  reason: string;
  card_last4: string | null;
  buyer: string | null;
  created_at: number;
}

export async function shopReceipts(ctx: AppContext, limit = 20): Promise<ShopReceipt[]> {
  const r = await ctx.db.execute({ sql: 'SELECT * FROM shop_receipts ORDER BY id DESC LIMIT ?', args: [limit] });
  return r.rows.map((row) => ({
    id: Number(row.id),
    sku: String(row.sku),
    amount_usd: formatUsd(Number(row.amount_cents)),
    approved: Number(row.approved) === 1,
    reason: String(row.reason),
    card_last4: row.card_last4 === null ? null : String(row.card_last4),
    buyer: row.buyer === null ? null : String(row.buyer),
    created_at: Number(row.created_at),
  }));
}
