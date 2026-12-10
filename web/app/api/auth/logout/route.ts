import { errorResponse, getContext, json, logOut } from '@axion402/backend';
import { SESSION_COOKIE, clearedCookie, readCookie, requireJson } from '@/app/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    requireJson(req);
    await logOut(await getContext(), readCookie(req.headers.get('cookie'), SESSION_COOKIE));
    return json(200, { ok: true }, { 'set-cookie': clearedCookie(req) });
  } catch (e) {
    return errorResponse(e);
  }
}
