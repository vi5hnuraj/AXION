import { AxionError, type OrderView } from '@axion402/core';
import type { Address, Hex } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import { Payer } from './chain';
import { purchase, type PurchaseInput } from './purchase';
import { AxionClient } from './client';
import { axionHome, readConfig, type AgentConfig } from './config';
import { ensClient, resolveService } from './ens';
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

/** Loads the wallet and settings, finds the service through ENS, and builds the client and payer. */
export async function openAgent(opts: { home?: string; fetch?: typeof fetch } = {}): Promise<Agent> {
  const home = axionHome(opts.home);
  const config = readConfig(home);
  if (!config.agent) throw new Error('No agent name. Run `axion link <name.eth>` first.');
  const account = loadWallet(home);

  let apiUrl = config.api_url;
  let escrow = config.escrow as Address | undefined;
  if (!apiUrl || !escrow) {
    const found = await resolveService(ensClient(config.rpc_url), config.service);
    apiUrl ??= found.api;
    escrow ??= found.escrow;
  }

  const client = new AxionClient({ baseUrl: apiUrl, service: config.service, agent: config.agent, account, fetch: opts.fetch });
  const payer = new Payer({ account, chainId: config.chain_id, rpcUrl: config.rpc_url, escrow });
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
