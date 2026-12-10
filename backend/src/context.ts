import { AEVUM_CHAIN, HOLD_AFTER_REFUSALS } from '@axion402/core';
import { DbEnsReader } from './agent-registry';
import { ViemChain, type Chain } from './chain';
import { loadConfig, type Config } from './config';
import { ensureSchema, openDb, withLease, type Db } from './db';
import { ViemEnsReader, type EnsReader } from './ens';
import { fixtureEns } from './fixture-ens';
import { createIssuer } from './issuer';
import type { Issuer } from './issuer/types';
import { OrderService, type HoldWriter } from './orders';
import { UniswapClient } from './uniswap';
import { EnsHoldWriter } from './hold';
import { createVoucherProvider } from './vouchers';
import type { VoucherProvider } from './vouchers/types';
import { WebhookDispatcher } from './webhooks';
import { hardhat, sepolia } from 'viem/chains';
import { shareContext } from '#axion-db';

export interface AppContext {
  cfg: Config;
  db: Db;
  ens: EnsReader;
  chain: Chain | null;
  issuer: Issuer;
  vouchers: VoucherProvider;
  orders: OrderService;
  service: string;
  holdWriter: HoldWriter | null;
  uniswap: UniswapClient | null;
  now: () => number;
}

export interface ContextOverrides {
  db?: Db;
  ens?: EnsReader;
  chain?: Chain | null;
  issuer?: Issuer;
  vouchers?: VoucherProvider;
  holdWriter?: HoldWriter | null;
  uniswap?: UniswapClient | null;
  webhooks?: WebhookDispatcher | null;
  now?: () => number;
}

export async function buildContext(cfg: Config, over: ContextOverrides = {}): Promise<AppContext> {
  const db = over.db ?? openDb(cfg.DATABASE_URL, cfg.DATABASE_AUTH_TOKEN);
  await ensureSchema(db);
  const ens =
    over.ens ??
    (cfg.ENS_FIXTURE
      ? fixtureEns(cfg)
      : cfg.AGENT_REGISTRY === 'ens'
        ? new ViemEnsReader(cfg.AEVUM_RPC_URL)
        : new DbEnsReader(db, cfg));
  const chain =
    over.chain !== undefined
      ? over.chain
      : cfg.ESCROW_ADDRESS && cfg.OPERATOR_PRIVATE_KEY && cfg.AEVUM_RPC_URL
        ? new ViemChain({
            rpcUrl: cfg.AEVUM_RPC_URL,
            chain: cfg.CHAIN_ID === hardhat.id ? hardhat : AEVUM_CHAIN,
            escrow: cfg.ESCROW_ADDRESS,
            usdc: cfg.USDC_ADDRESS,
            operatorKey: cfg.OPERATOR_PRIVATE_KEY,
            confirmations: cfg.CONFIRMATIONS,
            withOperatorLock: (fn) => withLease(db, 'operator', fn, { ttlMs: 30_000, waitMs: 8_000 }),
          })
        : null;
  const issuer = over.issuer ?? createIssuer(cfg, db);
  const vouchers = over.vouchers ?? createVoucherProvider(cfg);
  // The ENSv2 hold role only exists on Ethereum Aevum, so it is off on Aevum.
  // Freezing an agent means AevumPay.revokeAgent, which stops payments on-chain.
  const holdWriter: HoldWriter | null = over.holdWriter ?? null;
  const webhooks =
    over.webhooks !== undefined
      ? over.webhooks
      : new WebhookDispatcher(db, {
          secret: cfg.WEBHOOK_SECRET ?? cfg.CRON_SECRET ?? null,
          allowPrivate: cfg.WEBHOOK_ALLOW_PRIVATE,
          now: over.now,
        });
  const orders = new OrderService({
    db,
    ens,
    chain,
    issuer,
    vouchers,
    service: cfg.SERVICE_ENS_NAME,
    ordersPerMinute: cfg.AGENT_ORDERS_PER_MINUTE,
    holdWriter,
    holdAfterRefusals: cfg.HOLD_ENABLED && holdWriter ? HOLD_AFTER_REFUSALS : 0,
    webhooks,
    now: over.now,
  });
  const uniswap =
    over.uniswap !== undefined
      ? over.uniswap
      : cfg.UNISWAP_API_KEY
        ? new UniswapClient({ apiKey: cfg.UNISWAP_API_KEY, baseUrl: cfg.UNISWAP_API_URL, chainId: cfg.CHAIN_ID, usdc: cfg.USDC_ADDRESS })
        : null;
  return { cfg, db, ens, chain, issuer, vouchers, orders, service: cfg.SERVICE_ENS_NAME, holdWriter, uniswap, now: over.now ?? Date.now };
}

let cached: Promise<AppContext> | null = null;

/** The process-wide context, built once from environment variables. */
export function getContext(): Promise<AppContext> {
  if (!shareContext) return buildContext(loadConfig());
  if (!cached) {
    cached = buildContext(loadConfig()).catch((e) => {
      cached = null;
      throw e;
    });
  }
  return cached;
}
