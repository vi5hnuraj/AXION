import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { AxionError, LoginBody, SignupBody, type UserView } from '@axion402/core';
import type { z } from 'zod';
import type { AppContext } from './context';
import type { Db } from './db';

// Website accounts: a username, an email and a password. Passwords are stored as salted scrypt
// hashes; a session is a random token whose SHA-256 is stored, so a leaked database cannot be used
// to sign in.

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 8;
const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1, keyLength: 64 } as const;

type Ctx = Pick<AppContext, 'db' | 'now'>;

export interface Session {
  user: UserView;
  /** The secret to put in the cookie. Only its hash is stored. */
  token: string;
  expiresAt: number;
}

function derive(password: string, salt: Buffer, n: number, r: number, p: number, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, length, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keyLength);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await derive(password, Buffer.from(saltB64, 'base64'), Number(n), Number(r), Number(p), expected.length);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Checked against when the email is unknown, so an unknown email takes as long as a wrong password.
let dummyHash: Promise<string> | null = null;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? 'body');
    fields[key] ??= issue.message;
  }
  throw new AxionError('invalid_request', Object.values(fields)[0] ?? 'Invalid request', { details: { fields } });
}

async function startSession(ctx: Ctx, user: UserView): Promise<Session> {
  const token = randomBytes(32).toString('base64url');
  const now = ctx.now();
  const expiresAt = now + SESSION_TTL_MS;
  await ctx.db.execute({
    sql: 'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
    args: [sha256(token), user.id, expiresAt, now],
  });
  await ctx.db.execute({ sql: 'DELETE FROM sessions WHERE expires_at < ?', args: [now] });
  return { user, token, expiresAt };
}

async function conflictFor(db: Db, username: string, email: string): Promise<AxionError | null> {
  const r = await db.execute({
    sql: 'SELECT username_lower, email FROM users WHERE username_lower = ? OR email = ?',
    args: [username.toLowerCase(), email],
  });
  const row = r.rows[0];
  if (!row) return null;
  if (String(row.username_lower) === username.toLowerCase()) {
    return new AxionError('username_taken', 'That username is taken', { details: { fields: { username: 'That username is taken' } } });
  }
  return new AxionError('email_taken', 'An account with that email already exists', {
    details: { fields: { email: 'An account with that email already exists' } },
  });
}

export async function signUp(ctx: Ctx, raw: unknown): Promise<Session> {
  const body = parse(SignupBody, raw);
  const user: UserView = { id: randomUUID(), username: body.username, email: body.email, created_at: ctx.now() };
  const passwordHash = await hashPassword(body.password);
  try {
    await ctx.db.execute({
      sql: 'INSERT INTO users (id, username, username_lower, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      args: [user.id, user.username, user.username.toLowerCase(), user.email, passwordHash, user.created_at],
    });
  } catch (e) {
    throw (await conflictFor(ctx.db, body.username, body.email)) ?? e;
  }
  return startSession(ctx, user);
}

export async function logIn(ctx: Ctx, raw: unknown): Promise<Session> {
  const body = parse(LoginBody, raw);
  const now = ctx.now();
  const since = now - FAILURE_WINDOW_MS;

  const failures = await ctx.db.execute({
    sql: 'SELECT COUNT(*) AS n FROM login_failures WHERE email = ? AND at > ?',
    args: [body.email, since],
  });
  if (Number(failures.rows[0]?.n ?? 0) >= MAX_FAILURES) {
    throw new AxionError('too_many_attempts', 'Too many failed attempts. Try again in a few minutes.');
  }

  const found = await ctx.db.execute({
    sql: 'SELECT id, username, email, password_hash, created_at FROM users WHERE email = ?',
    args: [body.email],
  });
  const row = found.rows[0];
  let ok = false;
  if (row) {
    ok = await verifyPassword(body.password, String(row.password_hash));
  } else {
    dummyHash ??= hashPassword('not-a-real-password');
    await verifyPassword(body.password, await dummyHash);
  }
  if (!ok || !row) {
    await ctx.db.execute({ sql: 'INSERT INTO login_failures (email, at) VALUES (?, ?)', args: [body.email, now] });
    await ctx.db.execute({ sql: 'DELETE FROM login_failures WHERE at < ?', args: [since] });
    throw new AxionError('invalid_credentials', 'Invalid email or password');
  }

  await ctx.db.execute({ sql: 'DELETE FROM login_failures WHERE email = ?', args: [body.email] });
  return startSession(ctx, {
    id: String(row.id),
    username: String(row.username),
    email: String(row.email),
    created_at: Number(row.created_at),
  });
}

/** The user a session token belongs to, or null if it is unknown or expired. */
export async function getSessionUser(ctx: Ctx, token: string | undefined | null): Promise<UserView | null> {
  if (!token || token.length > 200) return null;
  const r = await ctx.db.execute({
    sql: `SELECT u.id, u.username, u.email, u.created_at FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.expires_at > ?`,
    args: [sha256(token), ctx.now()],
  });
  const row = r.rows[0];
  if (!row) return null;
  return { id: String(row.id), username: String(row.username), email: String(row.email), created_at: Number(row.created_at) };
}

export async function logOut(ctx: Ctx, token: string | undefined | null): Promise<void> {
  if (!token) return;
  await ctx.db.execute({ sql: 'DELETE FROM sessions WHERE token_hash = ?', args: [sha256(token)] });
}
