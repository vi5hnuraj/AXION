import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CreateVoucherInput, VoucherProvider, VoucherReward } from './types';

/**
 * A paid access token: the "voucher" is a signed string the agent sends back to a
 * gated endpoint. No supplier is involved, so the thing the agent buys is real and
 * checkable right away: pay tUSD8, get a token, unlock the endpoint.
 *
 * The token is `base64url(payload).base64url(hmac)` with HMAC-SHA256 over the
 * payload, so the server can verify it without storing anything.
 */
export interface AccessTokenPayload {
  v: 1;
  /** The order that paid for the token. */
  order: string;
  sku: string | null;
  merchant: string | null;
  amount_cents: number;
  /** Unix milliseconds. */
  expires_at: number;
}

const PREFIX = 'axp_';

function hmac(secret: string, body: string): Buffer {
  return createHmac('sha256', secret).update(body).digest();
}

export function signAccessToken(secret: string, payload: AccessTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${PREFIX}${body}.${hmac(secret, body).toString('base64url')}`;
}

export function verifyAccessToken(secret: string, token: string): AccessTokenPayload | null {
  if (!token.startsWith(PREFIX) || token.length > 4096) return null;
  const [body, sig] = token.slice(PREFIX.length).split('.');
  if (!body || !sig) return null;
  const expected = hmac(secret, body);
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AccessTokenPayload;
    if (payload.v !== 1 || typeof payload.order !== 'string') return null;
    if (Number(payload.expires_at) < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export class TokenVoucherProvider implements VoucherProvider {
  readonly name = 'token';
  readonly testMode = true;

  constructor(
    private readonly secret: string,
    private readonly baseUrl: string,
    private readonly ttlMs = 7 * 24 * 60 * 60 * 1000,
  ) {}

  async createReward(input: CreateVoucherInput): Promise<VoucherReward> {
    const token = signAccessToken(this.secret, {
      v: 1,
      order: input.idempotencyKey,
      sku: input.sku ?? null,
      merchant: input.merchant ?? null,
      amount_cents: input.amountCents,
      expires_at: Date.now() + this.ttlMs,
    });
    const base = this.baseUrl.replace(/\/+$/, '');
    return {
      rail: 'voucher',
      brand: 'Paid API access',
      id: token,
      link: `${base}/v1/paid/access?token=${encodeURIComponent(token)}`,
      code: token,
      product_id: input.sku ?? 'paid-api-access',
      provider: this.name,
      test_mode: false,
    };
  }
}
