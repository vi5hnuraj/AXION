import { describe, expect, it } from 'vitest';
import { buildContext } from './context';
import { loadConfig } from './config';
import { openDb } from './db';
import { dnsEncode } from './hold';
import { shopCheckout, shopReceipts } from './shop';

describe('shop checkout', () => {
  it('charges through the issuer, then declines the used card, keeping last-four receipts', async () => {
    const ctx = await buildContext(loadConfig({ SERVICE_ENS_NAME: 'axion402.test' }), { db: openDb(':memory:'), chain: null, uniswap: null });
    const issued = await ctx.issuer.createCard({ idempotencyKey: 'order-1', amountCents: 800, memo: 'test' });
    const card = await ctx.issuer.getCardDetails(issued.token);
    const body = { sku: 'coffee-mug', pan: card.pan, cvv: card.cvv, exp_month: card.exp_month, exp_year: card.exp_year, buyer: 'shopper.alice.eth' };

    expect(await shopCheckout(ctx, { ...body, sku: 'field-notebook' })).toMatchObject({ approved: false, reason: 'spend_limit_exceeded' });
    expect(await shopCheckout(ctx, body)).toEqual({ approved: true, reason: 'approved', sku: 'coffee-mug', amount_usd: '8.00', issuer: 'test', test_mode: true });
    expect(await shopCheckout(ctx, body)).toMatchObject({ approved: false, reason: 'card_closed' });

    const receipts = await shopReceipts(ctx);
    expect(receipts.map((r) => r.approved)).toEqual([false, true, false]);
    expect(receipts[1]).toMatchObject({ card_last4: card.pan.slice(-4), buyer: 'shopper.alice.eth', amount_usd: '8.00' });
    expect(JSON.stringify(receipts)).not.toContain(card.pan);
  });

  it('rejects unknown products and malformed cards', async () => {
    const ctx = await buildContext(loadConfig({}), { db: openDb(':memory:'), chain: null, uniswap: null });
    await expect(shopCheckout(ctx, { sku: 'nope', pan: '4242424242424242', cvv: '123', exp_month: 1, exp_year: 2030 })).rejects.toThrow(/No product/);
    await expect(shopCheckout(ctx, { sku: 'coffee-mug', pan: '12', cvv: '123', exp_month: 1, exp_year: 2030 })).rejects.toThrow();
  });
});

describe('dnsEncode', () => {
  it('encodes names in DNS wire format', () => {
    expect(dnsEncode('alice.eth')).toBe('0x05616c69636503657468' + '00');
    expect(dnsEncode('Shopper.Alice.eth')).toBe('0x0773686f7070657205616c69636503657468' + '00');
  });
});
