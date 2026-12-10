import { AxionError, type OrderView } from '@axion402/core';
import type { Address, Hex } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import { Payer } from './chain';
import { purchase, type PurchaseInput } from './purchase';
import { AxionClient } from './client';
import { axionHome, readConfig, type AgentConfig } from './config';
import { PurchaseStore } from './store';
import { swapForUsdc, UNISWAP_ROUTERS } from './swap';
import { loadWallet } from './wallet';

export interface Agent {
  home: string;
  config: AgentConfig;
  account: PrivateKeyAccount;
  client: AxionClient;
  payer: Payer;
  store: PurchaseStore;
  escrow: Address;
  apiUrl: string;
}

/** What a service says about itself at /v1/health. Only the fields the agent needs. */
interface ServiceHealth {
  service?: string;
  chain_id?: number | null;
  escrow?: string | null;
}

/** Null when the service cannot be reached or answers with something else. */
export async function readServiceHealth(apiUrl: string, f: typeof fetch = globalThis.fetch.bind(globalThis)): Promise<ServiceHealth | null> {
  try {
    const res = await f(`${apiUrl.replace(/\/+$/, '')}/v1/health`, { headers: { accept: 'application/json' } });
    return res.ok ? ((await res.json()) as ServiceHealth) : null;
  } catch {
    return null;
  }
}

/**
 * Loads the wallet and settings and builds the client and payer. Aevum has no ENS to look a service
 * up in, so the service reports its own signing name, chain and escrow at /v1/health.
 */
export async function openAgent(opts: { home?: string; fetch?: typeof fetch } = {}): Promise<Agent> {
  const home = axionHome(opts.home);
  const config = readConfig(home);
  const setup = 'Run `axion onboard --claim <code> --url <dashboard url>` first.';
  if (!config.agent) throw new Error(`No agent name. ${setup}`);
  if (!config.api_url) throw new Error(`No API URL. ${setup}`);
  const account = loadWallet(home);
  const apiUrl = config.api_url;

  const health = await readServiceHealth(apiUrl, opts.fetch);
  const escrow = (config.escrow ?? health?.escrow ?? undefined) as Address | undefined;
  if (!escrow) {
    throw new Error(
      health
        ? `${apiUrl} reports no escrow. The service needs ESCROW_ADDRESS and OPERATOR_PRIVATE_KEY, or set "escrow" in config.json.`
        : `Could not reach ${apiUrl}/v1/health. Check the URL, or set "escrow" in config.json.`,
    );
  }
  // The signed message must carry the name the server checks against, so the server's wins.
  const service = health?.service ?? config.service;
  const chainId = health?.chain_id ?? config.chain_id;

  const client = new AxionClient({ baseUrl: apiUrl, service, agent: config.agent, account, fetch: opts.fetch });
  const payer = new Payer({ account, chainId, rpcUrl: config.rpc_url, escrow });
  return { home, config, account, client, payer, store: new PurchaseStore(home), escrow, apiUrl };
}

/** Runs a purchase with everything the agent has set up. */
export async function buy(agent: Agent, input: PurchaseInput, log?: (m: string) => void) {
  const canSwap = (UNISWAP_ROUTERS[agent.payer.chainId] ?? []).length > 0;
  return purchase(input, {
    client: agent.client,
    payer: agent.payer,
    store: agent.store,
    log,
    swap: canSwap
      ? (units, onBroadcast) => swapForUsdc(agent.client, agent.payer, units, { maxWei: BigInt(agent.config.max_swap_wei), log, onBroadcast })
      : undefined,
  });
}

/** A short, model-safe summary of an order: masked card only. */
export function summarize(order: OrderView, resumeKey?: string, swapTx?: Hex | null) {
  return {
    order_id: order.order_id,
    phase: order.phase,
    amount_usd: order.amount_usd,
    merchant: order.merchant,
    card: order.card,
    voucher: order.voucher,
    /** One shape for either rail, so a model can read the result without branching. */
    fulfillment: order.voucher
      ? {
          rail: order.voucher.rail,
          brand: order.voucher.brand,
          rewardId: order.voucher.reward_id,
          claimLink: order.voucher.link,
          redemptionCode: order.voucher.code,
        }
      : order.card
        ? { rail: 'card' as const, brand: order.card.brand, last4: order.card.last4, exp: `${order.card.exp_month}/${order.card.exp_year}` }
        : null,
    error: order.error,
    decision: order.decision,
    tx: order.tx,
    ...(swapTx ? { funding: { provider: 'uniswap', tx: swapTx } } : {}),
    ...(resumeKey ? { resume_key: resumeKey } : {}),
  };
}

/** Turns an error into one line a person or a model can act on. */
export function explain(e: unknown): string {
  if (e instanceof AxionError) {
    if (e.code === 'policy_blocked') {
      const block = e.details?.block_number ? ` (ENS read at block ${e.details.block_number})` : '';
      return `Refused by the owner's rule "${e.rule}": ${e.message}${block}`;
    }
    return `${e.code}: ${e.message}`;
  }
  return e instanceof Error ? e.message : String(e);
}
