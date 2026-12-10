import { describe, expect, it } from 'vitest';
import type { SwapPrepareView } from '@axion402/core';
import type { Payer } from './chain';
import type { AxionClient } from './client';
import { swapForUsdc } from './swap';

const ROUTER = '0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b';

function setup(tx: Partial<SwapPrepareView['tx']> = {}, quote: Partial<SwapPrepareView['quote']> = {}) {
  const sent: unknown[] = [];
  const view: SwapPrepareView = {
    tx: { to: ROUTER, data: '0xabcdef', value: '4000000000000000', chain_id: 11155111, gas_limit: null, ...tx },
    quote: { amount_in_wei: '4000000000000000', amount_out_units: '12000000', route: 'classic, 1 hop', ...quote },
  };
  const client = { swapPrepare: async () => view } as unknown as AxionClient;
  const payer = {
    chainId: 11155111,
    account: {},
    ethBalance: async () => 10n ** 18n,
    waitFor: async () => undefined,
    wallet: {
      chain: undefined,
      sendTransaction: async (t: unknown) => {
        sent.push(t);
        return '0xfeed';
      },
    },
  } as unknown as Payer;
  return { client, payer, sent };
}

const opts = { maxWei: 10n ** 16n };

describe('swapForUsdc', () => {
  it('signs a swap to a known router within the limits', async () => {
    const { client, payer, sent } = setup();
    expect(await swapForUsdc(client, payer, 12_000_000n, opts)).toBe('0xfeed');
    expect(sent).toHaveLength(1);
  });

  it('refuses a transaction to an unknown contract', async () => {
    const { client, payer, sent } = setup({ to: '0x000000000000000000000000000000000000dEaD' });
    await expect(swapForUsdc(client, payer, 12_000_000n, opts)).rejects.toThrow(/not a known Uniswap router/);
    expect(sent).toHaveLength(0);
  });

  it('refuses to spend more ETH than the config allows', async () => {
    const { client, payer } = setup({ value: '20000000000000000' }, { amount_in_wei: '20000000000000000' });
    await expect(swapForUsdc(client, payer, 12_000_000n, opts)).rejects.toThrow(/over the/);
  });

  it('refuses a value far above the quote', async () => {
    const { client, payer } = setup({ value: '5000000000000000' });
    await expect(swapForUsdc(client, payer, 12_000_000n, opts)).rejects.toThrow(/far above/);
  });

  it('refuses a swap that returns too little tUSD8', async () => {
    const { client, payer } = setup({}, { amount_out_units: '11000000' });
    await expect(swapForUsdc(client, payer, 12_000_000n, opts)).rejects.toThrow(/needed/);
  });
});
