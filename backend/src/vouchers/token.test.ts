import { describe, expect, it } from 'vitest';
import { TokenVoucherProvider, signAccessToken, verifyAccessToken } from './token';

const SECRET = 'test-secret-for-access-tokens';
const payload = {
  v: 1 as const,
  order: `0x${'ab'.repeat(32)}`,
  sku: 'paid-api-access',
  merchant: null,
  amount_cents: 50,
  expires_at: Date.now() + 60_000,
};

describe('access tokens', () => {
  it('verifies a token it signed', () => {
    const token = signAccessToken(SECRET, payload);
    expect(verifyAccessToken(SECRET, token)).toEqual(payload);
  });

  it('refuses a token signed with another secret', () => {
    const token = signAccessToken('another-secret-entirely', payload);
    expect(verifyAccessToken(SECRET, token)).toBeNull();
  });

  it('refuses a token with a changed payload', () => {
    const token = signAccessToken(SECRET, payload);
    const [prefix, rest] = [token.slice(0, 4), token.slice(4)];
    const [body, sig] = rest.split('.');
    const forged = Buffer.from(JSON.stringify({ ...payload, amount_cents: 999_999 }), 'utf8').toString('base64url');
    expect(verifyAccessToken(SECRET, `${prefix}${forged}.${sig}`)).toBeNull();
    expect(body).not.toBe(forged);
  });

  it('refuses an expired token', () => {
    const token = signAccessToken(SECRET, { ...payload, expires_at: Date.now() - 1 });
    expect(verifyAccessToken(SECRET, token)).toBeNull();
  });

  it('issues a reward with the token as its code and link', async () => {
    const provider = new TokenVoucherProvider(SECRET, 'https://example.test');
    const reward = await provider.createReward({ idempotencyKey: payload.order, amountCents: 50, sku: 'paid-api-access' });
    expect(reward.provider).toBe('token');
    expect(reward.code?.startsWith('axp_')).toBe(true);
    expect(reward.link).toContain('/v1/paid/access?token=');
    expect(verifyAccessToken(SECRET, reward.code!)).not.toBeNull();
  });
});
