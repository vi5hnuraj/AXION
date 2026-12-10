import { errorResponse, getContext, json } from '@axion402/backend';

// Moves open orders forward when no one is polling them. Vercel Cron calls this once a day
// with "Authorization: Bearer $CRON_SECRET"; the payer's own 30-minute refund is the backstop.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(req: Request) {
  try {
    const ctx = await getContext();
    const secret = ctx.cfg.CRON_SECRET;
    if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
      return json(401, { error: { code: 'unauthorized', message: 'cron secret required' } });
    }
    const reconciled = await ctx.orders.reconcileOpen(100);
    const webhooks = await ctx.orders.flushWebhooks(50);
    return json(200, { ...reconciled, webhooks });
  } catch (e) {
    return errorResponse(e);
  }
}
