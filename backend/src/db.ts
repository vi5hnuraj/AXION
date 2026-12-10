export { openDb } from '#axion-db';

export type DbRow = Record<string, unknown>;

export interface DbStatement {
  sql: string;
  args: Array<string | number | null>;
}

export interface DbResult {
  rows: DbRow[];
  rowsAffected: number;
  lastInsertRowid?: number | bigint;
}

export interface Db {
  execute(statement: DbStatement): Promise<DbResult>;
  batch(statements: DbStatement[], mode: 'write'): Promise<unknown>;
}

const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    agent_name TEXT NOT NULL,
    agent_address TEXT NOT NULL,
    product TEXT NOT NULL,
    sku TEXT,
    merchant TEXT,
    note TEXT,
    amount_cents INTEGER NOT NULL,
    amount_units TEXT NOT NULL,
    phase TEXT NOT NULL,
    quote_expiry INTEGER,
    quote_signature TEXT,
    idempotency_key TEXT NOT NULL,
    request_fingerprint TEXT NOT NULL,
    decision_id INTEGER,
    pay_tx TEXT,
    settle_tx TEXT,
    settle_sent_at INTEGER,
    refund_tx TEXT,
    refund_sent_at INTEGER,
    issuer TEXT,
    card_token TEXT,
    card_last4 TEXT,
    card_brand TEXT,
    card_exp_month INTEGER,
    card_exp_year INTEGER,
    reward_provider TEXT,
    reward_rail TEXT,
    reward_brand TEXT,
    reward_id TEXT,
    reward_link TEXT,
    reward_code TEXT,
    reward_product_id TEXT,
    issue_attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    reconciled_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (agent_name, idempotency_key)
  )`,
  `CREATE INDEX IF NOT EXISTS orders_agent_created ON orders (agent_name, created_at)`,
  `CREATE INDEX IF NOT EXISTS orders_phase ON orders (phase)`,
  `CREATE TABLE IF NOT EXISTS decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_name TEXT NOT NULL,
    order_id TEXT,
    amount_cents INTEGER,
    decision TEXT NOT NULL,
    rule TEXT NOT NULL,
    reason TEXT NOT NULL,
    records_json TEXT,
    block_number TEXT,
    policy_hash TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS decisions_agent ON decisions (agent_name, id)`,
  `CREATE TABLE IF NOT EXISTS used_signatures (
    signature TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS leases (
    name TEXT PRIMARY KEY,
    holder TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS test_cards (
    token TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    pan TEXT NOT NULL UNIQUE,
    cvv TEXT NOT NULL,
    exp_month INTEGER NOT NULL,
    exp_year INTEGER NOT NULL,
    limit_cents INTEGER NOT NULL,
    memo TEXT,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS shop_receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    approved INTEGER NOT NULL,
    reason TEXT NOT NULL,
    card_last4 TEXT,
    buyer TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_lower TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS login_failures (
    email TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS login_failures_email ON login_failures (email, at)`,
  // Agents an account manages from the dashboard. The rules still live in ENS; this row links the
  // account to the agent's agent name and, once the agent runs its setup code, to its wallet.
  `CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    label TEXT NOT NULL,
    ens_name TEXT NOT NULL,
    address TEXT,
    card_cap_usd TEXT,
    daily_cap_usd TEXT,
    approve_above_usd TEXT,
    claim_hash TEXT,
    claim_expires_at INTEGER,
    claimed_at INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, ens_name)
  )`,
  `CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL,
    url TEXT NOT NULL,
    body TEXT NOT NULL,
    event TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS webhook_due ON webhook_deliveries (status, next_at)`,
  `CREATE INDEX IF NOT EXISTS webhook_order ON webhook_deliveries (order_id, id)`,
  `CREATE INDEX IF NOT EXISTS agents_user ON agents (user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS agents_claim ON agents (claim_hash)`,
];

/** Columns added after the first release; older databases get them by ALTER TABLE. */
const ORDERS_ADDED_COLUMNS: Record<string, string> = {
  webhook_url: 'TEXT',
  reward_provider: 'TEXT',
  reward_rail: 'TEXT',
  reward_brand: 'TEXT',
  reward_id: 'TEXT',
  reward_link: 'TEXT',
  reward_code: 'TEXT',
  reward_product_id: 'TEXT',
};

const DECISIONS_ADDED_COLUMNS: Record<string, string> = {
  policy_hash: 'TEXT',
};

export async function ensureSchema(db: Db): Promise<void> {
  await db.batch(SCHEMA.map((sql) => ({ sql, args: [] })), 'write');
  for (const [table, columns] of [
    ['orders', ORDERS_ADDED_COLUMNS],
    ['decisions', DECISIONS_ADDED_COLUMNS],
  ] as const) {
    const info = await db.execute({ sql: `PRAGMA table_info(${table})`, args: [] });
    const present = new Set(info.rows.map((r) => String(r.name)));
    for (const [name, type] of Object.entries(columns)) {
      if (!present.has(name)) await db.execute({ sql: `ALTER TABLE ${table} ADD COLUMN ${name} ${type}`, args: [] });
    }
  }
}

/** Takes a named lease if it is free or expired. Returns the holder token, or null if taken. */
export async function tryLease(db: Db, name: string, ttlMs: number): Promise<string | null> {
  const holder = crypto.randomUUID();
  const now = Date.now();
  const r = await db.execute({
    sql: `INSERT INTO leases (name, holder, expires_at) VALUES (?, ?, ?)
          ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at
          WHERE leases.expires_at < ?`,
    args: [name, holder, now + ttlMs, now],
  });
  return r.rowsAffected > 0 ? holder : null;
}

export async function releaseLease(db: Db, name: string, holder: string): Promise<void> {
  await db.execute({ sql: 'DELETE FROM leases WHERE name = ? AND holder = ?', args: [name, holder] });
}

/** Runs fn while holding a lease, waiting up to waitMs for it. Returns null if the lease never came free. */
export async function withLease<T>(
  db: Db,
  name: string,
  fn: () => Promise<T>,
  opts: { ttlMs?: number; waitMs?: number } = {},
): Promise<T | null> {
  const ttlMs = opts.ttlMs ?? 30_000;
  const deadline = Date.now() + (opts.waitMs ?? 0);
  let holder = await tryLease(db, name, ttlMs);
  while (!holder && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    holder = await tryLease(db, name, ttlMs);
  }
  if (!holder) return null;
  try {
    return await fn();
  } finally {
    await releaseLease(db, name, holder);
  }
}
