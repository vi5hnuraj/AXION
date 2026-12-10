import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { AEVUM_CHAIN_ID } from '@axion402/core';
import { z } from 'zod';

const hexAddress = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

/** Settings kept in <home>/config.json. Everything except `agent` and `service` is optional. */
export const AgentConfig = z.object({
  /** The agent's name, e.g. shopper.alice.aevumpay.eth. It is the name set up in the dashboard. */
  agent: z.string().optional(),
  /** The service name that goes into every signed request. The server's /v1/health reports the real one. */
  service: z.string().default('aevumpay.eth'),
  /** Where the service API lives. `axion onboard` sets it; /v1/health then supplies escrow and chain. */
  api_url: z.string().url().optional(),
  /** Overrides the escrow the service reports, for local development. */
  escrow: hexAddress.optional(),
  rpc_url: z.string().url().optional(),
  /** Overrides the chain the service reports. Defaults to QDay Aevum Testnet. */
  chain_id: z.number().int().default(AEVUM_CHAIN_ID),
  /** Most ETH (in wei, decimal string) one swap may spend. */
  max_swap_wei: z.string().regex(/^\d+$/).default('20000000000000000'),
});
export type AgentConfig = z.infer<typeof AgentConfig>;

/** Where the wallet, settings and purchase progress live. AXION_HOME overrides ~/.axion402. */
export function axionHome(override?: string): string {
  return override ?? process.env.AXION_HOME ?? join(homedir(), '.axion402');
}

export function ensureHome(home: string): void {
  mkdirSync(join(home, 'purchases'), { recursive: true });
}

export function readConfig(home: string): AgentConfig {
  const file = join(home, 'config.json');
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const env = {
    ...(process.env.AXION_AGENT ? { agent: process.env.AXION_AGENT } : {}),
    ...(process.env.AXION_SERVICE ? { service: process.env.AXION_SERVICE } : {}),
    ...(process.env.AXION_API_URL ? { api_url: process.env.AXION_API_URL } : {}),
    ...(process.env.AXION_RPC_URL ? { rpc_url: process.env.AXION_RPC_URL } : {}),
  };
  return AgentConfig.parse({ ...raw, ...env });
}

export function writeConfig(home: string, patch: Partial<AgentConfig>): AgentConfig {
  ensureHome(home);
  const file = join(home, 'config.json');
  const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const next = AgentConfig.parse({ ...current, ...patch });
  writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  return next;
}

/** Writes a file only the current user can read (best effort on Windows). */
export function writePrivate(file: string, data: string): void {
  writeFileSync(file, data, { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows: permissions are inherited from the user's profile folder.
  }
}
