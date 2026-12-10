import { errorResponse, getContext, json, renewClaim } from '@axion402/backend';
import { requireUser } from '@/app/lib/dashboard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** A fresh setup code for an agent that has not connected yet. */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await getContext();
    const user = await requireUser(ctx, req);
    return json(200, await renewClaim(ctx, user.id, (await params).id));
  } catch (e) {
    return errorResponse(e);
  }
}
