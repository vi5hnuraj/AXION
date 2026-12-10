import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import type { OrderView } from '@axion402/core';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { loadConfig } from './config';
import { buildContext } from './context';
import { ensureSchema, openDb } from './db';
import { createRouter } from './router';
import { FakeChain, FakeEns, signedRequest } from './testing';
import { WebhookDispatcher, safeWebhookUrl, signWebhook } from './webhooks';

const SERVICE = 'axion402.test';
const AGENT = 'shopper.alice.eth';
const SECRET = 'test-webhook-secret-1234';

class HttpError extends Error {}

async function setup(opts: { allowPrivate?: boolean; respond?: () => Response } = {}) {
  const operator = privateKeyToAccount(generatePrivateKey());
  const agent = privateKeyToAccount(generatePrivateKey());
  const db = openDb(':memory:');
  const ens = new FakeEns();
  ens.set(AGENT, agent.address, { status: 'active', cardCap: '20', dailyCap: '50' });
  const chain = new FakeChain(operator);
  const allowPrivate = opts.allowPrivate ?? true;
  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const respond = opts.respond ?? (() => new Response('ok', { status: 200 }));
  const webhooks = new WebhookDispatcher(db, {
    secret: SECRET,
    allowPrivate,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), headers: init.headers as Record<string, string>, body: String(init.body) });
      return respond();
    }) as unknown as typeof fetch,
  });
  const cfg = loadConfig({
    SERVICE_ENS_NAME: SERVICE,
    DATABASE_URL: ':memory:',
    WEBHOOK_SECRET: SECRET,
    WEBHOOK_ALLOW_PRIVATE: allowPrivate ? '1' : '',
  });
  const ctx = await buildContext(cfg, { db, ens, chain, webhooks });
  const handle = createRouter(async () => ctx);
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown, key?: string) => {
    const res = await handle(
      await signedRequest(agent, { service: SERVICE, agent: AGENT, method, path, body, idempotencyKey: key }),
    );
    return { status: res.status, body: (await res.json()) as any };
  };
  return { ctx, call, chain, agent, webhooks, calls, db };
}

function headersOf(headers: Record<string, string>, name: string): string {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  if (!key) throw new HttpError(`missing header ${name}`);
  return headers[key]!;
}

describe('webhook URL checks', () => {
  it('accepts a public https URL and keeps the query string', () => {
    expect(safeWebhookUrl('https://shop.test/hooks/pay?x=1')).toBe('https://shop.test/hooks/pay?x=1');
  });

  it('refuses loopback, private and named local hosts unless the deployment allows them', () => {
    for (const url of ['http://127.0.0.1:9/hook', 'http://10.1.2.3/hook', 'http://localhost/hook', 'http://db.internal/hook', 'http://192.168.0.5/hook']) {
      expect(safeWebhookUrl(url)).toBeNull();
    }
    expect(safeWebhookUrl('http://127.0.0.1:9/hook', { allowPrivate: true })).toBe('http://127.0.0.1:9/hook');
  });

  it('refuses other schemes and embedded credentials', () => {
    expect(safeWebhookUrl('ftp://shop.test/hook')).toBeNull();
    expect(safeWebhookUrl('https://user:pass@shop.test/hook')).toBeNull();
    expect(safeWebhookUrl('not a url')).toBeNull();
  });
});

describe('webhook signature', () => {
  it('is an HMAC over the timestamp and the body', () => {
    const expected = `sha256=${createHmac('sha256', SECRET).update('1700000000000.{"a":1}').digest('hex')}`;
    expect(signWebhook(SECRET, 1_700_000_000_000, '{"a":1}')).toBe(expected);
  });
});

describe('webhook delivery', () => {
  it('delivers a queued event once and marks it delivered', async () => {
    const db = openDb(':memory:');
    await ensureSchema(db);
    const calls: string[] = [];
    const d = new WebhookDispatcher(db, {
      secret: SECRET,
      allowPrivate: true,
      fetch: (async (url: string) => {
        calls.push(String(url));
        return new Response('ok', { status: 200 });
      }) as unknown as typeof fetch,
    });
    const queued = await d.queue('0xabc', 'https://shop.test/hook', {
      event: 'order.ready',
      order_id: '0xabc',
      status: 'delivered',
      phase: 'ready',
      amount_usd: '2.00',
      agent: AGENT,
      merchant: 'shop.test',
      products: { sku: null, product: 'card' },
      card: null,
      voucher: null,
      tx: { pay: null, settle: null, refund: null },
      error: null,
      sent_at: Date.now(),
    });
    expect(queued).toBe(true);
    expect(await d.flush()).toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(calls).toEqual(['https://shop.test/hook']);
    const again = await d.flush();
    expect(again.sent).toBe(0);
    const recent = await d.recent(null);
    expect(recent[0]).toMatchObject({ status: 'delivered', attempts: 1, event: 'order.ready' });
  });

  it('retries a failed delivery with a backoff, then gives up after four attempts', async () => {
    const db = openDb(':memory:');
    await ensureSchema(db);
    let clock = 1_700_000_000_000;
    const d = new WebhookDispatcher(db, {
      secret: SECRET,
      allowPrivate: true,
      now: () => clock,
      fetch: (async () => new Response('no', { status: 500 })) as unknown as typeof fetch,
    });
    await d.queue('0xabc', 'https://shop.test/hook', {
      event: 'order.failed',
      order_id: '0xabc',
      status: 'failed',
      phase: 'failed',
      amount_usd: '2.00',
      agent: AGENT,
      merchant: null,
      products: { sku: null, product: 'card' },
      card: null,
      voucher: null,
      tx: { pay: null, settle: null, refund: null },
      error: 'boom',
      sent_at: clock,
    });
    expect((await d.flush()).failed).toBe(1);
    // Not due yet: the first retry waits 30 seconds.
    expect((await d.flush()).failed).toBe(0);
    clock += 31_000;
    expect((await d.flush()).failed).toBe(1);
    clock += 5 * 60_000;
    expect((await d.flush()).failed).toBe(1);
    clock += 30 * 60_000;
    expect((await d.flush()).failed).toBe(1);
    expect((await d.recent('0xabc'))[0]).toMatchObject({ status: 'abandoned', attempts: 4 });
  });
});

describe('order webhooks', () => {
  it('posts one signed event when the card is delivered', async () => {
    const t = await setup();
    const created = (
      await t.call('POST', '/v1/orders', { amount_usd: '12.00', merchant: 'shop.test', webhook_url: 'http://127.0.0.1:9/hook' }, 'wh-1')
    ).body as OrderView;
    expect(created.phase).toBe('awaiting_payment');

    await t.chain.pay(t.agent.address, created.order_id, BigInt(created.payment!.amount), BigInt(created.payment!.expiry), created.payment!.signature);
    await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    t.chain.mine();
    const done = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(done.body.phase).toBe('ready');

    expect(t.calls.length).toBe(1);
    const call = t.calls[0]!;
    expect(call.url).toBe('http://127.0.0.1:9/hook');
    const timestamp = Number(headersOf(call.headers, 'x-axion402-timestamp'));
    expect(headersOf(call.headers, 'x-axion402-signature')).toBe(signWebhook(SECRET, timestamp, call.body));
    expect(JSON.parse(call.body)).toMatchObject({
      event: 'order.ready',
      status: 'delivered',
      phase: 'ready',
      order_id: created.order_id,
      amount_usd: '12.00',
    });
  });

  it('refuses a private webhook URL when the deployment does not allow one', async () => {
    const t = await setup({ allowPrivate: false });
    const r = await t.call('POST', '/v1/orders', { amount_usd: '12.00', merchant: 'shop.test', webhook_url: 'http://127.0.0.1:9/hook' }, 'wh-2');
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('invalid_webhook_url');
  });

  it('answers /v1/usage with the budget and order counts', async () => {
    const t = await setup();
    const r = await t.call('GET', '/v1/usage');
    expect(r.status).toBe(200);
    expect(r.body.budget.daily_cap_usd).toBe('50.00');
    expect(r.body.orders).toMatchObject({ total: 0, delivered: 0, in_progress: 0 });
  });
});
