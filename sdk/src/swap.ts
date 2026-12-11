import { isAddressEqual, type Address, type Hex } from 'viem';
import type { Payer } from './chain';
import type { AxionClient } from './client';

/**
 * Contracts a swap transaction may be sent to. The server builds the transaction through the
 * Uniswap API, but the agent signs it, so the agent checks where it goes before signing.
 * Aevum has no Uniswap deployment, so this list covers the one testnet where the SDK can
 * swap. Funding swaps stay off unless UNISWAP_API_KEY is set on the server.
 */
export const UNISWAP_ROUTERS: Record<number, Address[]> = {
  11155111: [
    '0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b', // UniversalRouter V2
    '0x7DfD4F31be6814D2906BDE155c3e1B146EAc1468', // UniversalRouter V2.1.1
    '0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3', // UniversalRouter V2.1.2
    '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD', // UniversalRouter V1.2
    '0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E', // SwapRouter02
  ],
};

/** Exact-output quotes add slippage on the input side; accept up to this much over the quoted ETH. */
const MAX_INPUT_OVER_QUOTE_BPS = 300n;

export interface SwapOptions {
  /** Most wei one swap may spend, from the agent's config. */
  maxWei: bigint;
  routers?: Address[];
  log?: (m: string) => void;
  /** Persist the transaction as soon as it is sent, before waiting for confirmation. */
  onBroadcast?: (hash: Hex) => void;
}

/** Swaps ETH for exactly `units` of tUSD8 through the Uniswap API and waits for it to land. */
export async function swapForUsdc(client: AxionClient, payer: Payer, units: bigint, o: SwapOptions): Promise<Hex> {
  const routers = o.routers ?? UNISWAP_ROUTERS[payer.chainId] ?? [];
  const prepared = await client.swapPrepare(units);
  const { tx, quote } = prepared;
  const value = BigInt(tx.value);
  const quoted = BigInt(quote.amount_in_wei);

  if (tx.chain_id !== payer.chainId) throw new Error(`Swap is for chain ${tx.chain_id}, wallet is on ${payer.chainId}`);
  if (!routers.some((r) => isAddressEqual(r, tx.to))) throw new Error(`Swap goes to ${tx.to}, which is not a known Uniswap router`);
  if (BigInt(quote.amount_out_units) !== units) throw new Error(`Swap quotes ${quote.amount_out_units} tUSD8 units, needed exactly ${units}`);
  if (value <= 0n || quoted <= 0n) throw new Error('Uniswap returned an invalid ETH input amount');
  if (value > o.maxWei) throw new Error(`Swap would spend ${value} wei, over the ${o.maxWei} wei limit in config`);
  if (value > quoted + (quoted * MAX_INPUT_OVER_QUOTE_BPS) / 10_000n) {
    throw new Error(`Swap sends ${value} wei, far above the quoted ${quoted}`);
  }
  if ((await payer.ethBalance()) <= value) throw new Error(`Not enough ETH: swap needs ${value} wei plus gas`);

  o.log?.(`swap via ${quote.route}: up to ${value} wei for ${quote.amount_out_units} tUSD8 units`);
  const hash = await payer.wallet.sendTransaction({
    account: payer.account,
    chain: payer.wallet.chain,
    to: tx.to,
    data: tx.data,
    value,
    ...(tx.gas_limit ? { gas: BigInt(tx.gas_limit) } : {}),
  });
  o.onBroadcast?.(hash);
  await payer.waitFor(hash);
  o.log?.(`swapped: ${hash}`);
  return hash;
}
