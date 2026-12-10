import { deleteAgent, errorResponse, getAgent, getContext, json } from '@axion402/backend';
import { agentStatus, requireUser } from '@/app/lib/dashboard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Setup progress and live state for one of the account's agents. The dashboard polls this. */
export async function GET(req: Request, { params }: Params) {
  try {
    const ctx = await getContext();
    const user = await requireUser(ctx, req);
    const agent = await getAgent(ctx, user.id, (await params).id);
    return json(200, await agentStatus(ctx, agent));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Removes the agent from the dashboard. Its agent rules and wallet are untouched. */
export async function DELETE(req: Request, { params }: Params) {
  try {
    const ctx = await getContext();
    const user = await requireUser(ctx, req);
    await deleteAgent(ctx, user.id, (await params).id);
    return json(200, { deleted: true });
  } catch (e) {
    return errorResponse(e);
  }
}
