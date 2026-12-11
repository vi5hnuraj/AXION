import { AEVUM_CHAIN, SERVICE_RECORD_KEYS } from '@axion402/core';
import { createPublicClient, http, isAddress, type Address, type PublicClient } from 'viem';
import { normalize } from 'viem/ens';

// Aevum has no public name registry. These helpers stay for deployments that serve
// records from their own resolver; the escrow and API URL normally come from config.

export function ensClient(rpcUrl?: string): PublicClient {
  return createPublicClient({ chain: AEVUM_CHAIN, transport: http(rpcUrl, { timeout: 20_000, retryCount: 2 }) }) as PublicClient;
}

export async function resolveService(pub: PublicClient, service: string): Promise<{ api: string; escrow: Address }> {
  const name = normalize(service);
  const [api, escrow] = await Promise.all([
    pub.getEnsText({ name, key: SERVICE_RECORD_KEYS.api }),
    pub.getEnsText({ name, key: SERVICE_RECORD_KEYS.escrow }),
  ]);
  if (!api) throw new Error(`${service} has no ${SERVICE_RECORD_KEYS.api} record`);
  if (!escrow || !isAddress(escrow)) throw new Error(`${service} has no valid ${SERVICE_RECORD_KEYS.escrow} record`);
  return { api, escrow };
}

export async function resolveAgent(pub: PublicClient, agent: string): Promise<Address | null> {
  return pub.getEnsAddress({ name: normalize(agent) });
}
