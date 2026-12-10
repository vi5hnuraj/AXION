import { describe, expect, it } from 'vitest';
import { approvalMessage, ESCROW_STATE, quoteTypedData, type OrderView, type RawRecords } from '@axion402/core';
import { recoverTypedDataAddress, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { claimAgent, claimMessage, createAgent } from './agents';
import { loadConfig } from './config';
import { buildContext } from './context';
import { openDb } from './db';
import type { Issuer } from './issuer/types';
import { TestIssuer } from './issuer/test-issuer';
import { createVoucherProvider } from './vouchers';
import type { VoucherProvider } from './vouchers/types';
import { createRouter } from './router';
import { FakeChain, FakeEns, signedRequest } from './testing';

const SERVICE = 'axion402.test';
const AGENT = 'shopper.alice.eth';

async function setup(
  opts: { records?: RawRecords; issuer?: (db: ReturnType<typeof openDb>) => Issuer; vouchers?: VoucherProvider; hold?: boolean } = {},
) {
  const operator = privateKeyToAccount(generatePrivateKey());
  const agent = privateKeyToAccount(generatePrivateKey());
  const owner = privateKeyToAccount(generatePrivateKey());
  const db = openDb(':memory:');
  const ens = new FakeEns();
  ens.set('alice.eth', owner.address, {});
  ens.set(AGENT, agent.address, { status: 'active', cardCap: '20', dailyCap: '50', ...opts.records });
  const chain = new FakeChain(operator);
  const clock = { offset: 0 };
  const now = () => Date.now() + clock.offset;
  chain.now = () => Math.floor(now() / 1000);
  const holds: string[] = [];
  const cfg = loadConfig({ SERVICE_ENS_NAME: SERVICE, DATABASE_URL: ':memory:', HOLD_ENABLED: opts.hold ? '1' : '' });
  const ctx = await buildContext(cfg, {
    db,
    ens,
    chain,
    now,
    issuer: opts.issuer ? opts.issuer(db) : undefined,
    vouchers: opts.vouchers,
    holdWriter: opts.hold
      ? {
          placeHold: async (name: string, reason: string) => {
            holds.push(`${name}: ${reason}`);
            return null;
          },
        }
      : null,
  });
  const handle = createRouter(async () => ctx);

  const call = async (
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    o: { key?: string; as?: PrivateKeyAccount; agent?: string; timestamp?: number } = {},
  ) => {
    const req = await signedRequest(o.as ?? agent, {
      service: SERVICE,
      agent: o.agent ?? AGENT,
      method,
      path,
      body,
      idempotencyKey: o.key,
      timestamp: o.timestamp ?? now(),
    });
    const res = await handle(req);
    return { status: res.status, body: (await res.json()) as any };
  };

  const order = (amount: string, key: string = crypto.randomUUID()) =>
    call('POST', '/v1/orders', { amount_usd: amount, product: 'card', merchant: 'shop.test' }, { key });

  const pay = (v: OrderView) =>
    chain.pay(agent.address, v.order_id, BigInt(v.payment!.amount), BigInt(v.payment!.expiry), v.payment!.signature);

  return { ctx, handle, call, order, pay, chain, ens, agent, operator, owner, clock, holds, db };
}

describe('orders', () => {
  it('lists vouchers as available and quotes them', async () => {
    const t = await setup();
    const catalog = await t.handle(new Request('http://test.local/v1/catalog'));
    expect((await catalog.json()).vouchers).toContainEqual(expect.objectContaining({ available: true }));
    const order = await t.call(
      'POST',
      '/v1/orders',
      { amount_usd: '12.00', product: 'voucher', sku: 'stripe-us-10' },
      { key: 'voucher-catalog' },
    );
    expect(order.status).toBe(402);
    expect(order.body.phase).toBe('awaiting_payment');
  });

  it('creates an order and answers 402 with a payable quote', async () => {
    const t = await setup();
    const r = await t.order('12.00');
    expect(r.status).toBe(402);
    const v = r.body as OrderView;
    expect(v.phase).toBe('awaiting_payment');
    expect(v.amount_usd).toBe('12.00');
    expect(v.payment!.amount).toBe('12000000');
    expect(v.decision?.rule).toBe('ok');
    const signer = await recoverTypedDataAddress({
      ...quoteTypedData(t.chain.chainId, t.chain.escrow, {
        orderId: v.order_id,
        payer: t.agent.address,
        amount: 12_000_000n,
        expiry: BigInt(v.payment!.expiry),
      }),
      signature: v.payment!.signature,
    });
    expect(signer).toBe(t.operator.address);
  });

  it('replays the same Idempotency-Key and rejects a different body', async () => {
    const t = await setup();
    const a = await t.order('12.00', 'key-1');
    const b = await t.order('12.00', 'key-1');
    expect(b.status).toBe(402);
    expect(b.body.order_id).toBe(a.body.order_id);
    const c = await t.order('13.00', 'key-1');
    expect(c.status).toBe(409);
    expect(c.body.error.code).toBe('idempotency_conflict');
  });

  it('requires an Idempotency-Key', async () => {
    const t = await setup();
    const r = await t.call('POST', '/v1/orders', { amount_usd: '5.00' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('missing_idempotency_key');
  });

  it('refuses over the card cap and records why', async () => {
    const t = await setup();
    const r = await t.order('50.00');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('policy_blocked');
    expect(r.body.error.rule).toBe('card_cap');
    const res = await t.handle(new Request(`http://test.local/v1/agents/${AGENT}`));
    const overview = (await res.json()) as any;
    expect(overview.decisions[0].rule).toBe('card_cap');
    expect(overview.decisions[0].block_number).toBe('1000');
  });

  it('counts open orders toward the daily cap', async () => {
    const t = await setup({ records: { dailyCap: '20' } });
    expect((await t.order('12.00')).status).toBe(402);
    const r = await t.order('12.00');
    expect(r.status).toBe(403);
    expect(r.body.error.rule).toBe('daily_cap');
  });

  it('refuses an unlisted merchant before producing a quote and exposes the effective list', async () => {
    const t = await setup({ records: { merchants: 'shop.test, other.test' } });
    t.ens.update('alice.eth', { merchants: 'shop.test' });
    const budget = await t.call('GET', '/v1/budget');
    expect(budget.body.merchant_hosts).toEqual(['shop.test']);

    const blocked = await t.call('POST', '/v1/orders', { amount_usd: '5.00', merchant: 'other.test' }, { key: crypto.randomUUID() });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.rule).toBe('merchant_not_allowed');
    expect((await t.order('5.00')).status).toBe(402);
  });

  it('reports the live budget', async () => {
    const t = await setup();
    await t.order('12.00');
    const r = await t.call('GET', '/v1/budget');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ card_cap_usd: '20.00', daily_cap_usd: '50.00', spent_24h_usd: '12.00', remaining_24h_usd: '38.00' });
  });

  it('issues a card after payment and shows it only after settlement', async () => {
    const t = await setup();
    const created = (await t.order('12.00')).body as OrderView;
    await t.pay(created);

    let r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.status).toBe(200);
    expect(r.body.phase).toBe('paid');
    expect(r.body.card).toBeNull();
    expect(r.body.tx.settle).toMatch(/^0x/);
    expect((await t.call('GET', `/v1/orders/${created.order_id}/card`)).status).toBe(409);

    t.chain.mine();
    r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('ready');
    expect(r.body.card).toMatchObject({ brand: 'VISA', test_mode: true, issuer: 'test' });

    const card = await t.call('GET', `/v1/orders/${created.order_id}/card`);
    expect(card.status).toBe(200);
    expect(card.body.pan).toMatch(/^424242\d{10}$/);
    expect(card.body.pan.slice(-4)).toBe(r.body.card.last4);

    const issuer = t.ctx.issuer;
    const charge = (amountCents: number) =>
      issuer.simulateCharge({
        pan: card.body.pan,
        cvv: card.body.cvv,
        expMonth: card.body.exp_month,
        expYear: card.body.exp_year,
        amountCents,
        descriptor: 'test',
      });
    expect(await charge(1300)).toEqual({ approved: false, reason: 'spend_limit_exceeded' });
    expect(await charge(1200)).toEqual({ approved: true, reason: 'approved' });
    expect(await charge(1200)).toEqual({ approved: false, reason: 'card_closed' });
  });

  it('issues a voucher reward after payment instead of a card', async () => {
    const t = await setup();
    const created = (
      await t.call('POST', '/v1/orders', { amount_usd: '10.00', product: 'voucher', sku: 'stripe-us-10' }, { key: crypto.randomUUID() })
    ).body as OrderView;
    expect(created.phase).toBe('awaiting_payment');
    await t.pay(created);

    let r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('paid');
    expect(r.body.card).toBeNull();
    expect(r.body.voucher).toBeNull();
    expect(r.body.tx.settle).toMatch(/^0x/);

    t.chain.mine();
    r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('ready');
    expect(r.body.card).toBeNull();
    expect(r.body.voucher).toMatchObject({
      provider: 'mock',
      test_mode: true,
      rail: 'voucher',
      brand: 'Stripe',
      product_id: 'stripe-us-10',
    });
    expect(r.body.voucher.reward_id).toMatch(/^mock_reward_/);
    expect(r.body.voucher.link).toMatch(/^https:\/\/gift\.test\/redeem\//);

    const row = await t.ctx.orders.load(created.order_id);
    expect(row?.reward_id).toBe(r.body.voucher.reward_id);
    expect(row?.card_token).toBeNull();
  });

  it('only exposes redemption details to the wallet recorded on the order or its verified dashboard account', async () => {
    const t = await setup();
    const input = { amount_usd: '10.00', product: 'voucher', sku: 'stripe-us-10' };
    const key = crypto.randomUUID();
    const { body: created } = await t.call('POST', '/v1/orders', input, { key });
    await t.pay(created);
    const orderPath = `/v1/orders/${created.order_id}`;
    await t.call('POST', `${orderPath}/confirm`, {});
    t.chain.mine();

    const delivered = await t.call('POST', `${orderPath}/confirm`, {});
    expect(delivered.body.voucher).toMatchObject({
      link: expect.stringMatching(/^https:\/\/gift\.test\/redeem\//),
      code: expect.stringMatching(/^MOCK-/),
    });
    const voucher = delivered.body.voucher;
    const masked = { brand: 'Stripe', rail: 'voucher', link: null, code: null };
    const publicResponse = await t.handle(new Request(`http://test.local/v1/agents/${AGENT}`));
    expect(publicResponse.status).toBe(200);
    const publicBody = await publicResponse.json();
    expect(publicBody.orders[0]).toMatchObject({ phase: 'ready', voucher: masked });
    expect((await t.call('GET', orderPath)).body.voucher).toEqual(voucher);
    expect((await t.call('GET', '/v1/orders')).body.orders[0].voucher).toEqual(voucher);
    expect((await t.call('POST', '/v1/orders', input, { key })).body.voucher).toEqual(voucher);

    const linkAgent = async (user: string, wallet?: PrivateKeyAccount) => {
      const { claim_code } = await createAgent(t.ctx, user, {
        label: 'Shopper', ens_name: AGENT, card_cap_usd: '20', daily_cap_usd: '50',
      });
      if (wallet) {
        await claimAgent(t.ctx, {
          code: claim_code,
          address: wallet.address,
          signature: await wallet.signMessage({ message: claimMessage(claim_code, wallet.address) }),
        });
      }
      return (await t.ctx.orders.listForAccountOwner(user))[0]?.voucher;
    };
    expect(await linkAgent('owner', t.agent)).toEqual(voucher);
    expect(await linkAgent('unverified')).toMatchObject(masked);
    // A second account linking a different wallet to the same agent name sees none of its orders.
    expect(await linkAgent('other-account', t.owner)).toBeUndefined();
    expect(await t.ctx.orders.decisions(AGENT, 100, t.owner.address)).toEqual([]);
    expect((await t.ctx.orders.decisions(AGENT, 100, t.agent.address)).length).toBeGreaterThan(0);

    t.ens.set(AGENT, t.owner.address, { status: 'active', cardCap: '20', dailyCap: '50' });
    expect((await t.call('GET', orderPath, undefined, { as: t.owner })).body.voucher).toMatchObject(masked);
    expect((await t.call('GET', '/v1/orders', undefined, { as: t.owner })).body.orders[0].voucher).toMatchObject(masked);
    expect((await t.call('POST', '/v1/orders', input, { key, as: t.owner })).body.voucher).toMatchObject(masked);
    expect((await t.ctx.orders.listForAccountOwner('owner'))[0]?.voucher).toEqual(voucher);
  });

  it('routes a card-only website to the exact-amount Virtual Visa rail', async () => {
    const t = await setup();
    const created = (
      await t.call('POST', '/v1/orders', { amount_usd: '12.00', product: 'voucher', merchant: 'example-store.com' }, { key: crypto.randomUUID() })
    ).body as OrderView;
    expect(created.phase).toBe('awaiting_payment');
    await t.pay(created);
    await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    t.chain.mine();

    const r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('ready');
    expect(r.body.card).toBeNull();
    expect(r.body.voucher).toMatchObject({
      rail: 'virtual_card',
      brand: 'Virtual Visa',
      product_id: 'Q24BD9EZ332JT',
    });
    const row = await t.ctx.orders.load(created.order_id);
    expect(row?.reward_rail).toBe('virtual_card');
    expect(row?.reward_brand).toBe('Virtual Visa');
  });

  it('refunds a voucher order when the provider keeps failing', async () => {
    const t = await setup({
      vouchers: {
        name: 'down',
        testMode: true,
        createReward: async () => {
          throw new Error('provider down');
        },
      },
    });
    const created = (
      await t.call('POST', '/v1/orders', { amount_usd: '10.00', product: 'voucher', sku: 'stripe-us-10' }, { key: crypto.randomUUID() })
    ).body as OrderView;
    await t.pay(created);
    for (let i = 0; i < 3; i++) await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    t.chain.mine();
    const r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('refunded');
    expect(r.body.error).toBe('voucher_failed');
  });

  it('keeps the mock default and needs a secret for the token provider', () => {
    expect(createVoucherProvider(loadConfig({})).name).toBe('mock');
    expect(() => createVoucherProvider(loadConfig({ VOUCHER_PROVIDER: 'token' }))).toThrow(/VOUCHER_TOKEN_SECRET/);
    expect(createVoucherProvider(loadConfig({ VOUCHER_PROVIDER: 'token', VOUCHER_TOKEN_SECRET: 'x'.repeat(20) })).name).toBe('token');
  });

  it('refunds when the owner pauses the agent between quote and payment', async () => {
    const t = await setup();
    const created = (await t.order('12.00')).body as OrderView;
    await t.pay(created);
    t.ens.update(AGENT, { status: 'paused' });

    let r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('paid');
    expect(r.body.tx.refund).toMatch(/^0x/);
    expect(r.body.error).toBe('agent_paused_before_issue');

    t.chain.mine();
    r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('refunded');
    expect(r.body.card).toBeNull();
  });

  it.each([
    { name: AGENT, records: { cardCap: '10' }, rule: 'card_cap' },
    { name: 'alice.eth', records: { dailyCap: '15' }, rule: 'daily_cap' },
    { name: 'alice.eth', records: { merchants: 'other.test' }, rule: 'merchant_not_allowed' },
  ] as const)('refunds an existing quote when $name tightens the $rule', async ({ name, records, rule }) => {
    const t = await setup();
    expect((await t.order('5.00')).status).toBe(402);
    const created = (await t.order('12.00')).body as OrderView;
    await t.pay(created);
    t.ens.update(name, records);

    const pending = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(pending.body.tx.settle).toBeNull();
    expect(pending.body.tx.refund).toMatch(/^0x/);
    expect(pending.body.decision).toMatchObject({ decision: 'blocked', rule });

    t.chain.mine();
    const refunded = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(refunded.body.phase).toBe('refunded');
    expect((await t.ctx.orders.load(created.order_id))?.card_token).toBeNull();
  });

  it('refunds after the issuer fails three times', async () => {
    const t = await setup({
      issuer: (db) => {
        const real = new TestIssuer(db);
        return Object.assign(Object.create(real), {
          name: 'flaky',
          testMode: true,
          createCard: async () => {
            throw new Error('issuer down');
          },
        }) as Issuer;
      },
    });
    const created = (await t.order('12.00')).body as OrderView;
    await t.pay(created);
    for (let i = 0; i < 3; i++) await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    t.chain.mine();
    const r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('refunded');
    expect(r.body.error).toBe('issuer_failed');
  });

  it('closes an issued card when the payer refunds before settlement', async () => {
    const t = await setup();
    const created = (await t.order('12.00')).body as OrderView;
    await t.pay(created);
    t.chain.failNextSend = true; // the settle transaction fails to send, so the card exists unsettled
    await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    const token = (await t.db.execute({ sql: 'SELECT card_token FROM orders WHERE id = ?', args: [created.order_id] })).rows[0]!
      .card_token as string;
    expect(token).toBeTruthy();
    t.chain.setState(created.order_id, ESCROW_STATE.Refunded); // as if the payer pulled it back after 30 minutes
    const r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('refunded');
    const details = await t.ctx.issuer.getCardDetails(token);
    const charge = await t.ctx.issuer.simulateCharge({
      pan: details.pan,
      cvv: details.cvv,
      expMonth: details.exp_month,
      expYear: details.exp_year,
      amountCents: 100,
      descriptor: 'test',
    });
    expect(charge).toEqual({ approved: false, reason: 'card_closed' });
  });

  it('expires an order nobody paid', async () => {
    const t = await setup();
    const created = (await t.order('12.00')).body as OrderView;
    t.clock.offset = 10 * 60 * 1000;
    const r = await t.call('POST', `/v1/orders/${created.order_id}/confirm`, {});
    expect(r.body.phase).toBe('expired');
  });

  it('does not let one agent read another agent’s order', async () => {
    const t = await setup();
    const created = (await t.order('12.00')).body as OrderView;
    const other = privateKeyToAccount(generatePrivateKey());
    t.ens.set('other.alice.eth', other.address, { status: 'active', cardCap: '20', dailyCap: '50' });
    const r = await t.call('GET', `/v1/orders/${created.order_id}`, undefined, { as: other, agent: 'other.alice.eth' });
    expect(r.status).toBe(404);
  });

  it('rejects bad, stale and replayed signatures', async () => {
    const t = await setup();
    const stranger = privateKeyToAccount(generatePrivateKey());
    expect((await t.call('GET', '/v1/budget', undefined, { as: stranger })).body.error.code).toBe('bad_signature');
    const stale = await t.call('GET', '/v1/budget', undefined, { timestamp: Date.now() - 10 * 60 * 1000 });
    expect(stale.body.error.code).toBe('stale_signature');
    expect(stale.body.error.details.server_time).toBeTypeOf('number');

    const ts = Date.now();
    const first = await t.call('GET', '/v1/budget', undefined, { timestamp: ts });
    const second = await t.call('GET', '/v1/budget', undefined, { timestamp: ts });
    expect(first.status).toBe(200);
    expect(second.body.error.code).toBe('replayed_signature');
  });

  it('fails closed when ENS cannot be read', async () => {
    const t = await setup();
    t.ens.down = true;
    const r = await t.order('12.00');
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('ens_unavailable');
  });

  it('parks orders above the approval amount until the approver signs', async () => {
    const approver = privateKeyToAccount(generatePrivateKey());
    const t = await setup({ records: { approveAbove: '10', approver: approver.address } });
    const r = await t.order('15.00');
    expect(r.status).toBe(202);
    expect(r.body.phase).toBe('awaiting_approval');
    expect(r.body.payment).toBeNull();
    const id = r.body.order_id as Hex;

    const approve = async (signer: PrivateKeyAccount, decision: 'approve' | 'reject' = 'approve') => {
      const timestamp = Date.now();
      const signature = await signer.signMessage({ message: approvalMessage({ service: SERVICE, orderId: id, decision, timestamp }) });
      const res = await t.handle(
        new Request(`http://test.local/v1/orders/${id}/approval`, {
          method: 'POST',
          body: JSON.stringify({ decision, timestamp, signature }),
        }),
      );
      return { status: res.status, body: (await res.json()) as any };
    };

    expect((await approve(t.agent)).body.error.code).toBe('not_approver');
    const ok = await approve(approver);
    expect(ok.status).toBe(200);
    expect(ok.body.phase).toBe('awaiting_payment');
    expect(ok.body.payment.amount).toBe('15000000');
    expect((await approve(approver)).body.error.code).toBe('wrong_phase');
  });

  it('places a hold after repeated refusals when the role is granted', async () => {
    const t = await setup({ hold: true });
    for (let i = 0; i < 3; i++) expect((await t.order('50.00')).status).toBe(403);
    expect(t.holds).toEqual([`${AGENT}: 3 refused orders in a row`]);
  });
});
