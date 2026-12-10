import { describe, expect, it } from 'vitest';
import { AxionError } from '@axion402/core';
import { buildContext, createRouter, loadConfig, openDb } from '@axion402/backend';
import { FakeChain, FakeEns } from '@axion402/backend/testing';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { AxionClient } from './client';
import { checkout } from './checkout';

const SERVICE = 'axion402.test';
const AGENT = 'shopper.alice.eth';

async function setup(serverSkewMs = 0) {
  const agent = privateKeyToAccount(generatePrivateKey());
  const ens = new FakeEns();
  ens.set(AGENT, agent.address, { status: 'active', cardCap: '20', dailyCap: '50' });
  const chain = new FakeChain(privateKeyToAccount(generatePrivateKey()));
  const ctx = await buildContext(loadConfig({ SERVICE_ENS_NAME: SERVICE }), {
    db: openDb(':memory:'),
    ens,
    chain,
    now: () => Date.now() + serverSkewMs,
  });
  const handle = createRouter(async () => ctx);
  const fetchViaRouter = (async (input: RequestInfo | URL, init?: RequestInit) => handle(new Request(input, init))) as typeof fetch;
  const client = new AxionClient({ baseUrl: 'http://test.local', service: SERVICE, agent: AGENT, account: agent, fetch: fetchViaRouter });
  return { client, chain, agent, ctx };
}

describe('AxionClient', () => {
  it('signs requests the server accepts', async () => {
    const { client } = await setup();
    const budget = await client.budget();
    expect(budget.card_cap_usd).toBe('20.00');
    const { status, order } = await client.createOrder({ amount_usd: '5.00', product: 'card', merchant: 'shop.test' }, 'k-1');
    expect(status).toBe(402);
    expect(order.payment?.amount).toBe('5000000');
    expect((await client.getOrder(order.order_id)).order_id).toBe(order.order_id);
    expect((await client.listOrders()).length).toBe(1);
  });

  it('corrects its clock from a stale-signature reply', async () => {
    const { client } = await setup(5 * 60 * 1000);
    expect((await client.budget()).agent).toBe(AGENT);
  });

  it('turns refusals into typed errors', async () => {
    const { client } = await setup();
    const err = await client.createOrder({ amount_usd: '25.00', product: 'card' }, 'k-2').catch((e) => e);
    expect(err).toBeInstanceOf(AxionError);
    expect(err.code).toBe('policy_blocked');
    expect(err.rule).toBe('card_cap');
  });
});

describe('checkout', () => {
  it('refuses to send a card anywhere but the merchant named at purchase', async () => {
    const { client, chain, agent } = await setup();
    const { order } = await client.createOrder({ amount_usd: '5.00', product: 'card', merchant: 'shop.test' }, 'k-3');
    const p = order.payment!;
    await chain.pay(agent.address, order.order_id, BigInt(p.amount), BigInt(p.expiry), p.signature);
    await client.confirm(order.order_id);
    chain.mine();
    expect((await client.confirm(order.order_id)).phase).toBe('ready');

    const sent: string[] = [];
    const shop = (async (url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(String(url));
      expect(init?.redirect).toBe('error');
      return Response.json({ approved: true, reason: 'approved', sku: 'coffee-mug', amount_usd: '5.00', issuer: 'test', test_mode: true });
    }) as typeof fetch;

    await expect(
      checkout(client, { orderId: order.order_id, checkoutUrl: 'https://evil.test/api/shop/checkout', sku: 'coffee-mug' }, shop),
    ).rejects.toThrow(/refusing/);
    await expect(
      checkout(client, { orderId: order.order_id, checkoutUrl: 'http://shop.test/api/shop/checkout', sku: 'coffee-mug' }, shop),
    ).rejects.toThrow(/https/);
    expect(sent).toEqual([]);

    const ok = await checkout(client, { orderId: order.order_id, checkoutUrl: 'https://shop.test/api/shop/checkout', sku: 'coffee-mug' }, shop);
    expect(ok.approved).toBe(true);
    expect(JSON.stringify(ok)).not.toMatch(/4242/);
    expect(sent).toEqual(['https://shop.test/api/shop/checkout']);
  });
});
