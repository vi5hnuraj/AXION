import { createAgent, errorResponse, getContext, json, listAgents, parseJson } from '@axion402/backend';
import { requireUser } from '@/app/lib/dashboard';
import { requireJson } from '@/app/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The signed-in account's agents. */
export async function GET(req: Request) {
  try {
    const ctx = await getContext();
    const user = await requireUser(ctx, req);
    return json(200, { agents: await listAgents(ctx, user.id) });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Creates an agent and answers with its one-time setup code. */
export async function POST(req: Request) {
  try {
    requireJson(req);
    const ctx = await getContext();
    const user = await requireUser(ctx, req);
    const raw = await req.text();
    if (raw.length > 4 * 1024) return json(413, { error: { code: 'invalid_request', message: 'Body is too large' } });
    return json(201, await createAgent(ctx, user.id, parseJson(raw)));
  } catch (e) {
    return errorResponse(e);
  }
}
