import { errorResponse, getContext, getSessionUser, json } from '@axion402/backend';
import { SESSION_COOKIE, readCookie } from '@/app/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Who is signed in on this browser. Answers { user: null } when nobody is. */
export async function GET(req: Request) {
  try {
    const user = await getSessionUser(await getContext(), readCookie(req.headers.get('cookie'), SESSION_COOKIE));
    return json(200, { user });
  } catch (e) {
    return errorResponse(e);
  }
}
