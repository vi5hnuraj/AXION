import { AxionError, type SwapPrepareView } from '@axion402/core';
import { getAddress, isAddress, isAddressEqual, type Address, type Hex } from 'viem';

// Uniswap Trading API: quote an exact tUSD8 amount paid for in native ETH, then build the swap
// transaction for the agent to sign. Our API key stays on the server; the agent signs and sends.

const NATIVE_ETH: Address = '0x0000000000000000000000000000000000000000';

export interface UniswapOptions {
  apiKey: string;
  baseUrl: string;
  chainId: number;
  usdc: Address;
  fetch?: typeof fetch;
}

interface ClassicQuote {
  input: { amount: string; token: string };
  output: { amount: string; token: string };
  route?: unknown[][];
  gasFeeUSD?: string;
}

export class UniswapClient {
  private readonly fetch: typeof fetch;

  constructor(private readonly o: UniswapOptions) {
    this.fetch = o.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Quotes exactly `amountUnits` of tUSD8 for the agent, paid in ETH, and returns the transaction to send. */
  async prepareSwap(swapper: Address, amountUnits: bigint): Promise<SwapPrepareView> {
    const { routing, quote } = await this.call<{ routing: string; quote: ClassicQuote }>('/quote', {
      type: 'EXACT_OUTPUT',
      amount: amountUnits.toString(),
      tokenIn: NATIVE_ETH,
      tokenOut: this.o.usdc,
      tokenInChainId: this.o.chainId,
      tokenOutChainId: this.o.chainId,
      swapper,
      routingPreference: 'BEST_PRICE',
    });
    if (routing !== 'CLASSIC') {
      throw new AxionError('swap_unavailable', `Uniswap offered ${routing} routing; only classic swaps are supported here`);
    }
    if (quote?.output?.amount !== amountUnits.toString() || !isAddress(quote.output.token) || !isAddressEqual(quote.output.token, this.o.usdc)) {
      throw new AxionError('swap_unavailable', 'Uniswap quote did not match the exact tUSD8 shortfall');
    }
    if (!/^[1-9]\d*$/.test(quote.input?.amount ?? '')) {
      throw new AxionError('swap_unavailable', 'Uniswap quote did not include a positive ETH input');
    }
    const { swap } = await this.call<{ swap: { to: string; data: Hex; value: string; chainId: number; gasLimit?: string } }>(
      '/swap',
      { quote },
    );
    if (!swap?.to || !swap.data) throw new AxionError('swap_unavailable', 'Uniswap returned no transaction');
    const hops = quote.route?.[0]?.length ?? 0;
    return {
      tx: {
        to: getAddress(swap.to),
        data: swap.data,
        value: BigInt(swap.value ?? '0').toString(),
        chain_id: swap.chainId,
        gas_limit: swap.gasLimit ?? null,
      },
      quote: {
        amount_in_wei: quote.input.amount,
        amount_out_units: quote.output.amount,
        route: `${routing.toLowerCase()}, ${hops || '?'} hop${hops === 1 ? '' : 's'}`,
      },
    };
  }

  private async call<T>(path: string, body: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.fetch(`${this.o.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': this.o.apiKey, 'x-permit2-disabled': 'true' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new AxionError('swap_unavailable', `Uniswap API unreachable: ${e instanceof Error ? e.message : String(e)}`);
    }
    const data = (await res.json().catch(() => null)) as (T & { errorCode?: string; detail?: string }) | null;
    if (!res.ok || !data) {
      const code = data?.errorCode ?? `HTTP ${res.status}`;
      throw new AxionError('swap_unavailable', `Uniswap ${path} failed: ${code}${data?.detail ? ` (${data.detail})` : ''}`, {
        details: { uniswap_error: code },
      });
    }
    return data;
  }
}
