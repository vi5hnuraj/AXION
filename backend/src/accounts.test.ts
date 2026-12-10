import { describe, expect, it } from 'vitest';
import { AxionError } from '@axion402/core';
import { SESSION_TTL_MS, getSessionUser, hashPassword, logIn, logOut, signUp, verifyPassword } from './accounts';
import { buildContext } from './context';
import { loadConfig } from './config';
import { openDb } from './db';

async function setup() {
  const clock = { now: 1_800_000_000_000 };
  const ctx = await buildContext(loadConfig({}), { db: openDb(':memory:'), chain: null, uniswap: null, now: () => clock.now });
  return { ctx, clock };
}

const signup = {
  username: 'Alice_01',
  email: 'Alice@Example.com',
  password: 'correct horse',
  confirm_password: 'correct horse',
};

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof AxionError ? e.code : `other:${String(e)}`;
  }
  return 'no error';
}

describe('passwords', () => {
  it('stores a salted scrypt hash that verifies only the right password', async () => {
    const a = await hashPassword('hunter2hunter2');
    const b = await hashPassword('hunter2hunter2');
    expect(a).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword('hunter2hunter2', a)).toBe(true);
    expect(await verifyPassword('hunter2hunter3', a)).toBe(false);
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
  });
});

describe('sign up', () => {
  it('creates the account, lowercases the email, keeps the username as typed, and signs the user in', async () => {
    const { ctx } = await setup();
    const session = await signUp(ctx, signup);
    expect(session.user).toMatchObject({ username: 'Alice_01', email: 'alice@example.com' });
    expect(session.expiresAt).toBe(1_800_000_000_000 + SESSION_TTL_MS);
    expect(await getSessionUser(ctx, session.token)).toMatchObject({ id: session.user.id, username: 'Alice_01' });

    const stored = await ctx.db.execute({ sql: 'SELECT password_hash FROM users', args: [] });
    const hash = String(stored.rows[0]?.password_hash);
    expect(hash).not.toContain('correct horse');
    const sessions = await ctx.db.execute({ sql: 'SELECT token_hash FROM sessions', args: [] });
    expect(String(sessions.rows[0]?.token_hash)).not.toBe(session.token);
  });

  it('refuses a taken username (any capitalisation) and a taken email', async () => {
    const { ctx } = await setup();
    await signUp(ctx, signup);
    expect(await code(signUp(ctx, { ...signup, username: 'alice_01', email: 'other@example.com' }))).toBe('username_taken');
    expect(await code(signUp(ctx, { ...signup, username: 'bob', email: 'ALICE@example.com' }))).toBe('email_taken');
  });

  it('names the field that is wrong', async () => {
    const { ctx } = await setup();
    const fields = async (body: unknown) => {
      try {
        await signUp(ctx, body);
      } catch (e) {
        return (e as AxionError).details?.fields;
      }
    };
    expect(await fields({ ...signup, username: 'a b' })).toHaveProperty('username');
    expect(await fields({ ...signup, username: 'ab' })).toHaveProperty('username');
    expect(await fields({ ...signup, email: 'nope' })).toHaveProperty('email');
    expect(await fields({ ...signup, password: 'short', confirm_password: 'short' })).toHaveProperty('password');
    expect(await fields({ ...signup, confirm_password: 'different one' })).toEqual({ confirm_password: 'Passwords do not match' });
  });
});

describe('log in', () => {
  it('signs in with the email and password, whatever the email capitalisation', async () => {
    const { ctx } = await setup();
    await signUp(ctx, signup);
    const session = await logIn(ctx, { email: ' ALICE@example.com ', password: 'correct horse' });
    expect(session.user.username).toBe('Alice_01');
    expect(await getSessionUser(ctx, session.token)).not.toBeNull();
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    const { ctx } = await setup();
    await signUp(ctx, signup);
    const wrong = await logIn(ctx, { email: 'alice@example.com', password: 'wrong password' }).catch((e: AxionError) => e);
    const unknown = await logIn(ctx, { email: 'nobody@example.com', password: 'wrong password' }).catch((e: AxionError) => e);
    expect(wrong).toBeInstanceOf(AxionError);
    expect((wrong as AxionError).code).toBe('invalid_credentials');
    expect((unknown as AxionError).message).toBe((wrong as AxionError).message);
  });

  it('stops after 8 failures in 10 minutes, even for the right password, then recovers', async () => {
    const { ctx, clock } = await setup();
    await signUp(ctx, signup);
    for (let i = 0; i < 8; i++) {
      expect(await code(logIn(ctx, { email: 'alice@example.com', password: 'nope nope nope' }))).toBe('invalid_credentials');
    }
    expect(await code(logIn(ctx, { email: 'alice@example.com', password: 'correct horse' }))).toBe('too_many_attempts');
    clock.now += 11 * 60 * 1000;
    expect(await code(logIn(ctx, { email: 'alice@example.com', password: 'correct horse' }))).toBe('no error');
  });
});

describe('sessions', () => {
  it('ends on logout and on expiry, and ignores unknown tokens', async () => {
    const { ctx, clock } = await setup();
    const a = await signUp(ctx, signup);
    const b = await logIn(ctx, { email: 'alice@example.com', password: 'correct horse' });

    await logOut(ctx, a.token);
    expect(await getSessionUser(ctx, a.token)).toBeNull();
    expect(await getSessionUser(ctx, b.token)).not.toBeNull();

    clock.now += SESSION_TTL_MS + 1;
    expect(await getSessionUser(ctx, b.token)).toBeNull();
    expect(await getSessionUser(ctx, 'made-up')).toBeNull();
    expect(await getSessionUser(ctx, undefined)).toBeNull();
  });
});
