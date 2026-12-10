import { errorResponse, getContext, json, shopReceipts } from '@axion402/backend';

// Recent demo-shop receipts (last four digits only), for the shop page.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return json(200, { receipts: await shopReceipts(await getContext()) });
  } catch (e) {
    return errorResponse(e);
  }
}
