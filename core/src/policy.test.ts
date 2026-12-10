import { describe, expect, it } from 'vitest';
import { evaluatePolicy } from './policy';
import { parentName, type RawRecords } from './records';

const APPROVER = '0x000000000000000000000000000000000000dEaD';

const agent = (over: RawRecords = {}): RawRecords => ({
  status: 'active',
  cardCap: '20',
  dailyCap: '50',
  approveAbove: null,
  approver: null,
  hold: null,
  ...over,
});

const decide = (amountCents: number, over: RawRecords = {}, parent: RawRecords | null = null, spentTodayCents = 0, merchant?: string) =>
  evaluatePolicy({ amountCents, agent: agent(over), parent, spentTodayCents, merchant });

describe('evaluatePolicy', () => {
  it('approves an order within every limit', () => {
    const d = decide(1200);
    expect(d.decision).toBe('approved');
    expect(d.rule).toBe('ok');
    expect(d.limits).toEqual({ cardCapCents: 2000, dailyCapCents: 5000, approveAboveCents: null, merchantHosts: null });
  });

  it.each([
    ['status missing', { status: null }, 'policy_missing'],
    ['card cap missing', { cardCap: '' }, 'policy_missing'],
    ['daily cap missing', { dailyCap: undefined }, 'policy_missing'],
    ['status unreadable', { status: 'on' }, 'policy_corrupt'],
    ['card cap unreadable', { cardCap: 'twenty' }, 'policy_corrupt'],
    ['daily cap negative', { dailyCap: '-5' }, 'policy_corrupt'],
    ['approve-above unreadable', { approveAbove: '1.234', approver: APPROVER }, 'policy_corrupt'],
    ['approver unreadable', { approver: '0x123' }, 'policy_corrupt'],
    ['approve-above without approver', { approveAbove: '10' }, 'policy_missing'],
  ])('refuses when %s', (_label, over, rule) => {
    const d = decide(1000, over as RawRecords);
    expect(d.decision).toBe('blocked');
    expect(d.rule).toBe(rule);
  });

  it('refuses a paused agent', () => {
    expect(decide(1000, { status: 'paused' }).rule).toBe('agent_paused');
    expect(decide(1000, { status: 'PAUSED' }).rule).toBe('agent_paused');
  });

  it('refuses an agent on hold', () => {
    const d = decide(1000, { hold: 'three refusals in a row' });
    expect(d.rule).toBe('agent_on_hold');
    expect(d.reason).toContain('three refusals');
  });

  it('refuses outside the global bounds', () => {
    expect(decide(1).rule).toBe('amount_out_of_bounds');
    expect(decide(0).rule).toBe('amount_out_of_bounds');
    expect(decide(1.5).rule).toBe('amount_out_of_bounds');
    expect(decide(60_000, { cardCap: '1000', dailyCap: '1000' }).rule).toBe('amount_out_of_bounds');
  });

  it('refuses over the per-card cap', () => {
    const d = decide(5000);
    expect(d.rule).toBe('card_cap');
    expect(d.reason).toContain('$20.00');
  });

  it('refuses when the day would go over the daily cap', () => {
    expect(decide(1200, {}, null, 3800).decision).toBe('approved');
    const d = decide(1200, {}, null, 3900);
    expect(d.rule).toBe('daily_cap');
  });

  it('parks orders above the approve-above amount', () => {
    const d = decide(1500, { approveAbove: '10', approver: APPROVER });
    expect(d.decision).toBe('pending_approval');
    expect(d.rule).toBe('approval_required');
    expect(decide(1000, { approveAbove: '10', approver: APPROVER }).decision).toBe('approved');
  });

  it('applies parent ceilings as the lower limit', () => {
    const d = decide(1500, {}, { cardCap: '10' });
    expect(d.rule).toBe('card_cap');
    expect(d.limits?.cardCapCents).toBe(1000);
    expect(decide(1200, {}, { dailyCap: '20' }, 1000).rule).toBe('daily_cap');
    expect(decide(1200, {}, {}).decision).toBe('approved');
  });

  it('requires an exact host from both merchant lists', () => {
    const child = { merchants: 'shop.test, supplies.test' };
    const parent = { merchants: 'shop.test, other.test' };
    expect(decide(500, child, parent, 0, 'SHOP.TEST').limits?.merchantHosts).toEqual(['shop.test']);
    expect(decide(500, child, parent, 0, 'SHOP.TEST').rule).toBe('ok');
    for (const merchant of [undefined, 'supplies.test', 'other.test', 'sub.shop.test', 'shop.test.example', 'shop.test:8443']) {
      expect(decide(500, child, parent, 0, merchant).rule).toBe('merchant_not_allowed');
    }
  });

  it('uses a parent-only list and treats disjoint lists as denying every host', () => {
    expect(decide(500, {}, { merchants: 'localhost:3000' }, 0, 'localhost:3000').rule).toBe('ok');
    expect(decide(500, { merchants: 'other.test' }, { merchants: 'shop.test' }, 0, 'shop.test').limits?.merchantHosts).toEqual([]);
  });

  it.each(['https://shop.test', '*.shop.test', 'shop.test/path', 'user@shop.test', 'shop.test,'])('rejects a malformed ENS list containing %s', (merchants) => {
    expect(decide(500, { merchants }, null, 0, 'shop.test').rule).toBe('policy_corrupt');
  });

  it('lets a paused or held parent stop every agent', () => {
    expect(decide(1000, {}, { status: 'paused' }).rule).toBe('parent_paused');
    expect(decide(1000, {}, { hold: 'fleet review' }).rule).toBe('agent_on_hold');
  });

  it('refuses when the parent records are unreadable', () => {
    expect(decide(1000, {}, { cardCap: 'lots' }).rule).toBe('policy_corrupt');
  });

  it('checks pauses before amounts', () => {
    expect(decide(999_999, { status: 'paused' }).rule).toBe('agent_paused');
  });

  it('refuses a burst of orders above the velocity limit', () => {
    const d = evaluatePolicy({
      amountCents: 100,
      agent: agent(),
      parent: null,
      spentTodayCents: 0,
      velocity: { ordersInWindow: 6, limit: 6, windowSeconds: 60 },
    });
    expect(d.decision).toBe('blocked');
    expect(d.rule).toBe('velocity');
  });

  it('allows orders below the velocity limit, and when the rule is off', () => {
    const below = evaluatePolicy({
      amountCents: 100,
      agent: agent(),
      parent: null,
      spentTodayCents: 0,
      velocity: { ordersInWindow: 2, limit: 6, windowSeconds: 60 },
    });
    expect(below.rule).toBe('ok');
    const off = evaluatePolicy({
      amountCents: 100,
      agent: agent(),
      parent: null,
      spentTodayCents: 0,
      velocity: { ordersInWindow: 99, limit: 0, windowSeconds: 60 },
    });
    expect(off.rule).toBe('ok');
  });
});

describe('parentName', () => {
  it('finds the parent of a subname', () => {
    expect(parentName('shopper.alice.eth')).toBe('alice.eth');
    expect(parentName('a.b.alice.eth')).toBe('b.alice.eth');
    expect(parentName('alice.eth')).toBeNull();
    expect(parentName('eth')).toBeNull();
  });
});
