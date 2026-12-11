import { createClient } from '@libsql/client';
import { ensureSchema } from '../backend/src/db';

/**
 * Copies the local demo database into a hosted libsql database (Turso).
 * Usage: TURSO_URL=libsql://… TURSO_TOKEN=… npx tsx scripts/seed-remote.ts
 */
const url = process.env.TURSO_URL;
const authToken = process.env.TURSO_TOKEN;
if (!url || !authToken) throw new Error('Set TURSO_URL and TURSO_TOKEN');

const local = createClient({ url: 'file:web/.data/axion.db' });
const remote = createClient({ url, authToken });
await ensureSchema(remote as never);

const TABLES = ['agents', 'orders', 'decisions', 'test_cards', 'shop_receipts', 'webhook_deliveries'];

for (const table of TABLES) {
  const { rows } = await local.execute(`select * from ${table}`);
  const cols = rows.length > 0 ? Object.keys(rows[0]!) : [];
  if (cols.length === 0) {
    console.log(`${table}: 0 rows`);
    continue;
  }
  const sql = `insert or replace into ${table} (${cols.join(',')}) values (${cols.map(() => '?').join(',')})`;
  for (const row of rows) await remote.execute({ sql, args: cols.map((c) => (row as Record<string, unknown>)[c] as never) });
  console.log(`${table}: ${rows.length} rows`);
}

const check = await remote.execute('select count(*) as n from agents');
console.log('remote agents:', check.rows[0]?.n);
