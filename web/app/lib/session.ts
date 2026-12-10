import { cookies } from 'next/headers';
import { AxionError, type UserView } from '@axion402/core';
import { SESSION_TTL_MS, getContext, getSessionUser } from '@axion402/backend';

export const SESSION_COOKIE = 'axion_session';

export function readCookie(header: string | null, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

function isHttps(req: Request): boolean {
  return new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
}

/** The Set-Cookie value that signs a browser in. HttpOnly, so page scripts never see the token. */
export function sessionCookie(token: string, req: Request): string {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
}

export function clearedCookie(req: Request): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}`;
}

/**
 * Sign-in and sign-up only accept JSON. A page on another site cannot send a JSON body without the
 * browser asking us first, so this keeps other sites from posting to these routes for the visitor.
 */
export function requireJson(req: Request): void {
  if (!req.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    throw new AxionError('invalid_request', 'Send the request as JSON');
  }
}

/** The signed-in user for this request, or null. Never throws: a broken database means signed out. */
export async function getCurrentUser(): Promise<UserView | null> {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;
    return await getSessionUser(await getContext(), token);
  } catch {
    return null;
  }
}
