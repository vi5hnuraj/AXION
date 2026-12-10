import { errorResponse, getContext, json, parseJson, shopCheckout } from '@axion402/backend';

// The demo shop's JSON checkout. Agents reach it through the SDK's checkout, which sends the card
// here only if this host is the merchant named when the card was bought.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const raw = await req.text();
    if (raw.length > 8 * 1024) return json(413, { error: { code: 'invalid_request', message: 'Body is too large' } });
    return json(200, await shopCheckout(await getContext(), parseJson(raw)));
  } catch (e) {
    return errorResponse(e);
  }
}
