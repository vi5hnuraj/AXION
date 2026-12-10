import { claimAgent, errorResponse, getContext, json, parseJson } from '@axion402/backend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Called by the agent's CLI (axion onboard) with the setup code, its wallet address and a signature by
 * that wallet. No session: the one-time code is the credential.
 */
export async function POST(req: Request) {
  try {
    const raw = await req.text();
    if (raw.length > 4 * 1024) return json(413, { error: { code: 'invalid_request', message: 'Body is too large' } });
    return json(200, await claimAgent(await getContext(), parseJson(raw)));
  } catch (e) {
    return errorResponse(e);
  }
}
