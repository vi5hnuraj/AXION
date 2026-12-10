import { AxionError, type CardDetails } from '@axion402/core';
import { randomInt } from 'node:crypto';
import type { Db } from '../db';
import type { ChargeInput, ChargeResult, IssuedCard, Issuer } from './types';

/** Test card range (Visa 424242...), so generated numbers never collide with real cards. */
const TEST_BIN = '424242';

function luhnCheckDigit(partial: string): string {
  let sum = 0;
  for (let i = 0; i < partial.length; i++) {
    let d = Number(partial[partial.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

function newPan(): string {
  let body = TEST_BIN;
  while (body.length < 15) body += String(randomInt(10));
  return body + luhnCheckDigit(body);
}

/**
 * A simulated card issuer with the rules that matter for the demo: one card per order,
 * a spend limit equal to the order amount, and the card closes after its first approved charge.
 * Cards live in the test_cards table so the simulator works across serverless invocations.
 */
export class TestIssuer implements Issuer {
  readonly name = 'test';
  readonly testMode = true;

  constructor(private readonly db: Db) {}

  async createCard(input: { idempotencyKey: string; amountCents: number; memo: string }): Promise<IssuedCard> {
    const existing = await this.db.execute({
      sql: 'SELECT * FROM test_cards WHERE idempotency_key = ?',
      args: [input.idempotencyKey],
    });
    if (existing.rows[0]) return this.toIssued(existing.rows[0]);

    const now = new Date();
    const card = {
      token: `test_card_${crypto.randomUUID()}`,
      pan: newPan(),
      cvv: String(randomInt(100, 1000)),
      expMonth: now.getUTCMonth() + 1,
      expYear: now.getUTCFullYear() + 3,
    };
    await this.db.execute({
      sql: `INSERT INTO test_cards (token, idempotency_key, pan, cvv, exp_month, exp_year, limit_cents, memo, state, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
            ON CONFLICT(idempotency_key) DO NOTHING`,
      args: [card.token, input.idempotencyKey, card.pan, card.cvv, card.expMonth, card.expYear, input.amountCents, input.memo, Date.now()],
    });
    const row = await this.db.execute({
      sql: 'SELECT * FROM test_cards WHERE idempotency_key = ?',
      args: [input.idempotencyKey],
    });
    return this.toIssued(row.rows[0]!);
  }

  async getCardDetails(token: string): Promise<CardDetails> {
    const r = await this.db.execute({ sql: 'SELECT * FROM test_cards WHERE token = ?', args: [token] });
    const row = r.rows[0];
    if (!row) throw new AxionError('not_found', 'Card not found at issuer');
    return { ...this.toIssued(row), pan: String(row.pan), cvv: String(row.cvv) };
  }

  async closeCard(token: string): Promise<void> {
    await this.db.execute({ sql: "UPDATE test_cards SET state = 'CLOSED' WHERE token = ?", args: [token] });
  }

  async simulateCharge(input: ChargeInput): Promise<ChargeResult> {
    const r = await this.db.execute({ sql: 'SELECT * FROM test_cards WHERE pan = ?', args: [input.pan] });
    const row = r.rows[0];
    if (!row) return { approved: false, reason: 'card_not_found' };
    if (String(row.cvv) !== input.cvv) return { approved: false, reason: 'cvv_mismatch' };
    if (Number(row.exp_month) !== input.expMonth || Number(row.exp_year) !== input.expYear) {
      return { approved: false, reason: 'expiry_mismatch' };
    }
    if (row.state !== 'OPEN') return { approved: false, reason: 'card_closed' };
    if (input.amountCents > Number(row.limit_cents)) return { approved: false, reason: 'spend_limit_exceeded' };
    // Single use: close on the first approved charge. The conditional update makes two
    // simultaneous charges approve at most once.
    const closed = await this.db.execute({
      sql: "UPDATE test_cards SET state = 'CLOSED' WHERE token = ? AND state = 'OPEN'",
      args: [String(row.token)],
    });
    if (closed.rowsAffected === 0) return { approved: false, reason: 'card_closed' };
    return { approved: true, reason: 'approved' };
  }

  private toIssued(row: Record<string, unknown>): IssuedCard {
    return {
      token: String(row.token),
      last4: String(row.pan).slice(-4),
      brand: 'VISA',
      exp_month: Number(row.exp_month),
      exp_year: Number(row.exp_year),
      issuer: this.name,
      test_mode: true,
    };
  }
}
