import { errorResponse, getContext, json, parseJson, signUp } from '@axion402/backend';
import { requireJson, sessionCookie } from '@/app/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    requireJson(req);
    const raw = await req.text();
    if (raw.length > 4 * 1024) return json(413, { error: { code: 'invalid_request', message: 'Body is too large' } });
    const session = await signUp(await getContext(), parseJson(raw));
    return json(201, { user: session.user }, { 'set-cookie': sessionCookie(session.token, req) });
  } catch (e) {
    return errorResponse(e);
  }
}
