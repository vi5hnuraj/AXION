import { handleV1 } from '@axion402/backend';

// The agent API. All logic lives in @axion402/backend; this file only forwards requests.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = (req: Request) => handleV1(req);
export const POST = (req: Request) => handleV1(req);
