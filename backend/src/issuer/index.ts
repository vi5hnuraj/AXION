import type { Config } from '../config';
import type { Db } from '../db';
import { TestIssuer } from './test-issuer';
import type { Issuer } from './types';

/** Aevum has no card program, so every deployment uses the simulated issuer. */
export function createIssuer(cfg: Config, db: Db): Issuer {
  void cfg;
  return new TestIssuer(db);
}

export type { Issuer } from './types';
