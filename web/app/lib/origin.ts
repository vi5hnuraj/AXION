import { headers } from 'next/headers';

/** The site's own origin, for links and commands shown to the user. Server only. */
export async function siteOrigin(): Promise<string> {
  const fixed = process.env.PUBLIC_BASE_URL?.trim();
  if (fixed) return fixed.replace(/\/+$/, '');
  const h = await headers();
  return originFrom(h.get('x-forwarded-host') ?? h.get('host'), h.get('x-forwarded-proto'));
}

/** Builds an origin from a host header, assuming http only for local addresses. */
export function originFrom(host: string | null, proto: string | null): string {
  const name = (host ?? 'localhost:3000').split(',')[0]!.trim();
  const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(name);
  const scheme = proto?.split(',')[0]?.trim() || (local ? 'http' : 'https');
  return `${scheme}://${name}`;
}
