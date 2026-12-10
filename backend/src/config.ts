import { z } from 'zod';
import { AEVUM_CHAIN_ID, TUSD8 } from '@axion402/core';
import { getAddress, type Address, type Hex } from 'viem';

const address = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'expected an address')
  .transform((v) => getAddress(v) as Address);
const privateKey = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, 'expected a 32-byte hex private key')
  .transform((v) => v as Hex);
const flag = z
  .string()
  .optional()
  .transform((v) => v === '1' || v === 'true');
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const Schema = z.object({
  DATABASE_URL: z.string().default('file:.data/axion.db'),
  DATABASE_AUTH_TOKEN: optional(z.string()),
  AEVUM_RPC_URL: optional(z.string().url()),
  CHAIN_ID: z.coerce.number().int().default(AEVUM_CHAIN_ID),
  ESCROW_ADDRESS: optional(address),
  USDC_ADDRESS: optional(address).transform((v) => v ?? (TUSD8 as Address)),
  OPERATOR_PRIVATE_KEY: optional(privateKey),
  SERVICE_ENS_NAME: z.string().default('aevumpay.eth'),
  /** Where agent rules come from. QDay Aevum has no ENS, so the app database holds them. */
  AGENT_REGISTRY: z.enum(['db', 'ens']).default('db'),
  /** Wallet that signs approvals for orders above an agent's approve-above amount. */
  AGENT_APPROVER: optional(address),
  /** Comma-separated merchant hosts an agent may buy from. Unset means any shop. */
  AGENT_MERCHANTS: optional(z.string()),
  PUBLIC_BASE_URL: optional(z.string().url()),
  ISSUER: z.enum(['test']).default('test'),
  VOUCHER_PROVIDER: z.enum(['mock', 'token']).default('mock'),
  /** Signing key for paid access tokens (VOUCHER_PROVIDER=token). */
  VOUCHER_TOKEN_SECRET: optional(z.string().min(16)),
  /** Orders one agent may create per minute. 0 turns the velocity rule off. */
  AGENT_ORDERS_PER_MINUTE: z.coerce.number().int().min(0).max(600).default(6),
  UNISWAP_API_KEY: optional(z.string()),
  UNISWAP_API_URL: z.string().url().default('https://trade-api.gateway.uniswap.org/v1'),
  CONFIRMATIONS: z.coerce.number().int().min(0).max(12).default(1),
  CRON_SECRET: optional(z.string()),
  /** HMAC key for order webhooks. Falls back to CRON_SECRET when unset. */
  WEBHOOK_SECRET: optional(z.string().min(16)),
  /** Local development only: allow webhook URLs on loopback or private addresses. */
  WEBHOOK_ALLOW_PRIVATE: flag,
  HOLD_ENABLED: flag,
  /** The agent featured on the landing page and in the local demo. */
  DEMO_AGENT_NAME: optional(z.string()),
  /** Local demo only: serve the agent's rules from memory instead of Aevum ENS. */
  ENS_FIXTURE: flag,
  ENS_FIXTURE_AGENT_ADDRESS: optional(address),
  ENS_FIXTURE_CARD_CAP: z.string().default('50'),
  ENS_FIXTURE_DAILY_CAP: z.string().default('500'),
});

export type Config = z.infer<typeof Schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid server configuration: ${issues}`);
  }
  const cfg = parsed.data;
  if (env.VERCEL && cfg.DATABASE_URL.startsWith('file:')) {
    throw new Error('DATABASE_URL must point at Turso (libsql://...) on Vercel; a local file would be lost between requests');
  }
  return cfg;
}
