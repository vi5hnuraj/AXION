import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OrderPhase } from '@axion402/core';
import type { Hex } from 'viem';
import { ensureHome } from './config';

/** What the agent has done for one purchase, saved after every step so a crash resumes safely. */
export interface PurchaseRecord {
  /** Also the order's Idempotency-Key, so re-sending the create request returns the same order. */
  key: string;
  amount_usd: string;
  /** `card` (single-use test card) or `voucher` (brand gift card, else Virtual Visa). */
  product?: 'card' | 'voucher';
  merchant: string | null;
  sku: string | null;
  note: string | null;
  webhook_url?: string | null;
  order_id: Hex | null;
  phase: OrderPhase | 'started';
  swap_tx: Hex | null;
  pay_tx: Hex | null;
  created_at: number;
  updated_at: number;
}

export class PurchaseStore {
  constructor(private readonly home: string) {
    ensureHome(home);
  }

  private file(key: string): string {
    if (!/^[\w-]{1,128}$/.test(key)) throw new Error('Bad purchase key');
    return join(this.home, 'purchases', `${key}.json`);
  }

  load(key: string): PurchaseRecord | null {
    const f = this.file(key);
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as PurchaseRecord) : null;
  }

  save(rec: PurchaseRecord): void {
    rec.updated_at = Date.now();
    const f = this.file(rec.key);
    writeFileSync(`${f}.tmp`, JSON.stringify(rec, null, 2));
    renameSync(`${f}.tmp`, f);
  }

  /** Purchases that stopped before reaching a final phase. */
  unfinished(): PurchaseRecord[] {
    const dir = join(this.home, 'purchases');
    return readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as PurchaseRecord)
      .filter((r) => !['ready', 'refunded', 'rejected', 'expired', 'failed'].includes(r.phase))
      .sort((a, b) => a.created_at - b.created_at);
  }
}
