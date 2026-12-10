import { describe, expect, it } from 'vitest';
import { AxionError, TUSD8 } from '@axion402/core';
import { UniswapClient } from './uniswap';

const SWAPPER = '0x1111111111111111111111111111111111111111';
const ROUTER = '0x3a9d48ab9751398bbfa63ad67599bb04e4bdf98b';

function mockFetch(replies: Record<string, { status: number; body: unknown }>) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    const path = new URL(url).pathname.replace('/v1', '');
    const r = replies[path]!;
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const client = (f: typeof fetch) =>
  new UniswapClient({ apiKey: 'test-key', baseUrl: 'https://trade-api.test/v1', chainId: 11155111, usdc: TUSD8, fetch: f });

describe('UniswapClient', () => {
  it('quotes exact tUSD8 out for native ETH and returns the swap transaction', async () => {
    const quote = { input: { amount: '4000000000000000', token: '0x0' }, output: { amount: '12000000', token: TUSD8 }, route: [[{}, {}]] };
    const { f, calls } = mockFetch({
      '/quote': { status: 200, body: { routing: 'CLASSIC', quote } },
      '/swap': { status: 200, body: { swap: { to: ROUTER, data: '0xabcdef', value: '0x0e35fa931a0000', chainId: 11155111, gasLimit: '250000' } } },
    });
    const view = await client(f).prepareSwap(SWAPPER, 12_000_000n);

    expect(calls[0]!.body).toMatchObject({
      type: 'EXACT_OUTPUT',
      amount: '12000000',
      tokenIn: '0x0000000000000000000000000000000000000000',
      tokenOut: TUSD8,
      tokenInChainId: 11155111,
      tokenOutChainId: 11155111,
      swapper: SWAPPER,
    });
    expect(calls[0]!.headers['x-api-key']).toBe('test-key');
    expect(calls[0]!.headers['x-permit2-disabled']).toBe('true');
    expect(calls[1]!.body).toEqual({ quote });
    expect(view.tx.to).toBe('0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b');
    expect(view.tx.value).toBe('4000000000000000');
    expect(view.quote).toEqual({ amount_in_wei: '4000000000000000', amount_out_units: '12000000', route: 'classic, 2 hops' });
  });

  it('turns Uniswap errors into swap_unavailable', async () => {
    const { f } = mockFetch({ '/quote': { status: 404, body: { errorCode: 'NoRouteFoundError', detail: 'No quotes available' } } });
    const err = await client(f).prepareSwap(SWAPPER, 12_000_000n).catch((e) => e);
    expect(err).toBeInstanceOf(AxionError);
    expect(err.code).toBe('swap_unavailable');
    expect(err.message).toMatch(/NoRouteFoundError/);
  });

  it.each([
    { amount: '11999999', token: TUSD8 },
    { amount: '12000001', token: TUSD8 },
    { amount: '12000000', token: ROUTER },
  ])('refuses a quote for the wrong token or amount before requesting calldata', async (output) => {
    const { f, calls } = mockFetch({
      '/quote': { status: 200, body: { routing: 'CLASSIC', quote: { input: { amount: '4000000000000000' }, output } } },
    });
    await expect(client(f).prepareSwap(SWAPPER, 12_000_000n)).rejects.toMatchObject({ code: 'swap_unavailable' });
    expect(calls).toHaveLength(1);
  });
});
