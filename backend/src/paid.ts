import { AxionError } from '@axion402/core';
import type { AppContext } from './context';
import { verifyAccessToken, type AccessTokenPayload } from './vouchers/token';

/**
 * The paid endpoint. An agent pays tUSD8 into AevumPay for a "voucher" order, the
 * server issues a signed access token (VOUCHER_PROVIDER=token), and this function
 * trades that token for a receipt the agent can check and keep.
 */
export interface PaidAccessView {
  entitlement: 'paid-api-access';
  order: {
    order_id: string;
    agent: string;
    amount_usd: string;
    phase: string;
    pay_tx: string | null;
    settle_tx: string | null;
    refund_tx: string | null;
  };
  token: AccessTokenPayload;
  verified: {
    payment_in_escrow: boolean;
    settled: boolean;
    refunded: boolean;
    policy_hash: string | null;
  };
  expires_at: string;
}

export async function paidAccess(ctx: AppContext, token: string): Promise<PaidAccessView> {
  const secret = ctx.cfg.VOUCHER_TOKEN_SECRET;
  if (!secret) throw new AxionError('not_configured', 'Paid access is not configured on this server');
  const payload = verifyAccessToken(secret, token);
  if (!payload) throw new AxionError('invalid_token', 'Send a valid paid access token');
  const order = await ctx.orders.load(payload.order);
  if (!order) throw new AxionError('not_found', 'No order behind this token');
  let policyHash: string | null = null;
  if (order.decision_id !== null) {
    const r = await ctx.db.execute({ sql: 'SELECT policy_hash FROM decisions WHERE id = ?', args: [order.decision_id] });
    const hash = r.rows[0]?.policy_hash;
    policyHash = hash === null || hash === undefined ? null : String(hash);
  }
  return {
    entitlement: 'paid-api-access',
    order: {
      order_id: order.id,
      agent: order.agent_name,
      amount_usd: (order.amount_cents / 100).toFixed(2),
      phase: order.phase,
      pay_tx: order.pay_tx,
      settle_tx: order.settle_tx,
      refund_tx: order.refund_tx,
    },
    token: payload,
    verified: {
      payment_in_escrow: order.pay_tx !== null,
      settled: order.settle_tx !== null,
      refunded: order.refund_tx !== null,
      policy_hash: policyHash,
    },
    expires_at: new Date(Number(payload.expires_at)).toISOString(),
  };
}
