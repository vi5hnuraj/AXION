import { createClient } from '@libsql/client';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Db } from './db';

export const shareContext = true;

export function openDb(url: string, authToken?: string): Db {
  if (url.startsWith('file:') && !url.includes(':memory:')) {
    const file = url.slice('file:'.length);
    mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  return createClient({ url, authToken });
}
