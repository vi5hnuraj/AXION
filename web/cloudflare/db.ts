/// <reference types="@cloudflare/workers-types" />
import { env } from 'cloudflare:workers';
import type { Db, DbRow, DbStatement } from '@axion402/backend';

export const shareContext = false;

export function openDb(): Db {
  const database = env.AXION_DB;
  const prepare = ({ sql, args }: DbStatement) => database.prepare(sql).bind(...args);

  return {
    async execute(statement) {
      const result = await prepare(statement).all<DbRow>();
      return { rows: result.results, rowsAffected: result.meta.changes, lastInsertRowid: result.meta.last_row_id };
    },
    batch: (statements) => database.batch(statements.map(prepare)),
  };
}
