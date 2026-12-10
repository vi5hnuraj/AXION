import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import type { Db } from './db';

// Signed order webhooks. A shop or an agent that passes webhook_url on POST /v1/orders
// gets one POST when the order stops moving: ready, failed, refunded, rejected or expired.
// Delivery is best effort and retried on a backoff, so a handler must be idempotent.

/** Attempts per event: one immediate try plus three retries. */
const MAX_ATTEMPTS = 4;
/** Wait before retry 1, 2 and 3. */
const BACKOFF_MS = [30_000, 5 * 60_000, 30 * 60_000];
const TIMEOUT_MS = 5_000;
const MAX_URL_LENGTH = 2048;

export interface WebhookPayload {
  event: `order.${string}`;
  order_id: string;
  status: string;
  phase: string;
  amount_usd: string;
  agent: string;
  merchant: string | null;
  products: { sku: string | null; product: string };
  card: { last4: string; brand: string; exp_month: number; exp_year: number; test_mode: boolean } | null;
  voucher: { brand: string; reward_id: string } | null;
  tx: { pay: string | null; settle: string | null; refund: string | null };
  error: string | null;
  sent_at: number;
}

/**
 * Checks a webhook URL before it is stored. Private and loopback hosts are refused
 * unless the deployment asks for them, so an agent cannot make the server post to
 * a service only the server can reach.
 */
export function safeWebhookUrl(raw: string | null | undefined, opts: { allowPrivate?: boolean } = {}): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return null;
  const blockedName =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal';
  if (blockedName) return opts.allowPrivate ? url.toString() : null;
  if (isIP(host)) {
    if (opts.allowPrivate) return url.toString();
    if (isPrivateAddress(host)) return null;
  }
  return url.toString();
}

function isPrivateAddress(host: string): boolean {
  if (host.includes(':')) {
    const h = host.toLowerCase();
    return h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80');
  }
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** `sha256=<hex>` over `${timestamp}.${body}`, the same shape the old API used. */
export function signWebhook(secret: string, timestamp: number, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

export interface WebhookDispatcherOptions {
  /** HMAC key for X-Axion402-Signature. Without it, nothing is sent. */
  secret: string | null;
  allowPrivate: boolean;
  now?: () => number;
  fetch?: typeof fetch;
  timeoutMs?: number;
  log?: (event: string, data: Record<string, unknown>) => void;
}

/** Stores and sends order webhooks, with retries that a cron or the next request flushes. */
export class WebhookDispatcher {
  private readonly now: () => number;
  private readonly doFetch: typeof fetch;
  private readonly timeoutMs: number;
  private readonly log: (event: string, data: Record<string, unknown>) => void;

  constructor(
    private readonly db: Db,
    private readonly o: WebhookDispatcherOptions,
  ) {
    this.now = o.now ?? Date.now;
    this.doFetch = o.fetch ?? fetch;
    this.timeoutMs = o.timeoutMs ?? TIMEOUT_MS;
    this.log = o.log ?? (() => {});
  }

  get enabled(): boolean {
    return Boolean(this.o.secret);
  }

  get allowPrivate(): boolean {
    return this.o.allowPrivate;
  }

  /** Saves one event for delivery. Returns false when the URL or the secret is missing. */
  async queue(orderId: string, url: string | null, payload: WebhookPayload): Promise<boolean> {
    const safe = safeWebhookUrl(url, { allowPrivate: this.o.allowPrivate });
    if (!safe || !this.o.secret) return false;
    const now = this.now();
    await this.db.execute({
      sql: `INSERT INTO webhook_deliveries (order_id, url, body, event, attempts, next_at, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, 0, ?, 'pending', ?, ?)`,
      args: [orderId, safe, JSON.stringify(payload), payload.event, now, now, now],
    });
    return true;
  }

  /** Sends every delivery that is due. Safe to call often: a row is only taken once per run. */
  async flush(limit = 10): Promise<{ sent: number; failed: number; skipped: number }> {
    if (!this.o.secret) return { sent: 0, failed: 0, skipped: 0 };
    const now = this.now();
    const due = await this.db.execute({
      sql: `SELECT id, order_id, url, body, event, attempts FROM webhook_deliveries
            WHERE status = 'pending' AND next_at <= ? ORDER BY next_at ASC LIMIT ?`,
      args: [now, limit],
    });
    let sent = 0;
    let failed = 0;
    for (const row of due.rows) {
      const id = Number(row.id);
      const taken = await this.db.execute({
        sql: `UPDATE webhook_deliveries SET status = 'sending', updated_at = ? WHERE id = ? AND status = 'pending'`,
        args: [now, id],
      });
      if (taken.rowsAffected === 0) continue;
      const body = String(row.body);
      const timestamp = this.now();
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        'user-agent': 'axion402-webhooks/1',
        'x-axion402-timestamp': String(timestamp),
        'x-axion402-signature': signWebhook(this.o.secret, timestamp, body),
        'x-axion402-event': String(row.event),
      };
      let ok = false;
      let error = '';
      try {
        const res = await this.doFetch(String(row.url), {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        ok = res.ok;
        if (!ok) error = `HTTP ${res.status}`;
      } catch (e) {
        error = e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200);
      }
      if (ok) {
        sent++;
        await this.db.execute({
          sql: `UPDATE webhook_deliveries SET status = 'delivered', attempts = attempts + 1, updated_at = ? WHERE id = ?`,
          args: [this.now(), id],
        });
        this.log('webhook_delivered', { order: String(row.order_id), event: String(row.event), url: String(row.url) });
        continue;
      }
      failed++;
      const attempts = Number(row.attempts) + 1;
      const abandoned = attempts >= MAX_ATTEMPTS;
      const nextAt = abandoned ? this.now() : this.now() + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]!;
      await this.db.execute({
        sql: `UPDATE webhook_deliveries SET status = ?, attempts = ?, next_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
        args: [abandoned ? 'abandoned' : 'pending', attempts, nextAt, error, this.now(), id],
      });
      this.log(abandoned ? 'webhook_abandoned' : 'webhook_retry', { order: String(row.order_id), attempts, error });
    }
    return { sent, failed, skipped: 0 };
  }

  /** Recent deliveries, for the dashboard. */
  async recent(orderId: string | null, limit = 20) {
    const capped = Math.min(Math.max(limit, 1), 100);
    const r = orderId
      ? await this.db.execute({
          sql: 'SELECT * FROM webhook_deliveries WHERE order_id = ? ORDER BY id DESC LIMIT ?',
          args: [orderId, capped],
        })
      : await this.db.execute({ sql: 'SELECT * FROM webhook_deliveries ORDER BY id DESC LIMIT ?', args: [capped] });
    return r.rows.map((d) => ({
      id: Number(d.id),
      order_id: String(d.order_id),
      url: String(d.url),
      event: String(d.event),
      attempts: Number(d.attempts),
      status: String(d.status),
      last_error: d.last_error === null || d.last_error === undefined ? null : String(d.last_error),
      created_at: Number(d.created_at),
      updated_at: Number(d.updated_at),
    }));
  }
}
