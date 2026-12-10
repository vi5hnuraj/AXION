import { ESCROW_STATE, type OrderView } from '@axion402/core';
import { describe, expect, it, vi } from 'vitest';
import type { Hex } from 'viem';
import type { Payer } from './chain';
import type { AxionClient } from './client';
import { purchase, type PurchaseDeps } from './purchase';
import type { PurchaseRecord, PurchaseStore } from './store';

const SWAP = '0xaaaa';
const PAYMENT = '0xbbbb';

function setup() {
  const orders = new Map<string, PurchaseRecord>();
  const state = { balance: 20_000n };
  const order: OrderView = {
    order_id: '0xabcd',
    agent: 'shopper.alice.eth',
    product: 'card',
    sku: null,
    merchant: 'shop.test',
    phase: 'awaiting_payment',
    amount_usd: '0.50',
    payment: {
      chain_id: 11155111,
      escrow: '0x0000000000000000000000000000000000000001',
      token: '0x0000000000000000000000000000000000000002',
      amount: '500000',
      expiry: 1_900_000_000,
      signature: '0x1234',
      function: 'pay(bytes32,uint256,uint256,bytes)',
    },
    card: null,
    voucher: null,
    tx: { pay: null, settle: null, refund: null },
    error: null,
    decision: null,
    created_at: 0,
    updated_at: 0,
  };
  const payer = {
    usdcBalance: vi.fn(async () => state.balance),
    allowance: vi.fn(async () => 500_000n),
    checkQuote: vi.fn(),
    escrowState: vi.fn(async () => ({ state: ESCROW_STATE.None })),
    txStatus: vi.fn(async () => 'pending'),
    waitFor: vi.fn(async (hash: Hex) => { if (hash === SWAP) state.balance = 500_000n; }),
    pay: vi.fn(async () => PAYMENT),
  };
  const deps: PurchaseDeps = {
    client: { createOrder: async () => ({ order }), confirm: async () => ({ ...order, phase: 'ready' }) } as unknown as AxionClient,
    payer: payer as unknown as Payer,
    store: {
      load: (key: string) => structuredClone(orders.get(key) ?? null),
      save: (record: PurchaseRecord) => { orders.set(record.key, structuredClone(record)); },
    } as unknown as PurchaseStore,
  };
  return { deps, orders, payer };
}

describe('Uniswap purchase funding', () => {
  it('saves an in-flight shortfall swap and resumes without broadcasting another', async () => {
    const { deps, orders, payer } = setup();
    const swap = vi.fn(async (_units: bigint, onBroadcast: (hash: Hex) => void): Promise<Hex> => {
      onBroadcast(SWAP);
      throw new Error('RPC receipt timeout');
    });
    deps.swap = swap;
    await expect(purchase({ amountUsd: '0.50' }, deps)).rejects.toThrow('RPC receipt timeout');
    const saved = [...orders.values()][0]!;
    expect(saved.swap_tx).toBe(SWAP);
    expect(swap).toHaveBeenCalledWith(480_000n, expect.any(Function));
    expect(payer.pay).not.toHaveBeenCalled();

    const { record } = await purchase({ resumeKey: saved.key }, deps);
    expect(record.swap_tx).toBe(SWAP);
    expect(payer.waitFor).toHaveBeenCalledWith(SWAP);
    expect(payer.pay).toHaveBeenCalledTimes(1);
    expect(swap).toHaveBeenCalledTimes(1);
  });

  it('keeps the funding transaction visible and stops if tUSD8 is still missing', async () => {
    const { deps, orders, payer } = setup();
    deps.swap = async (_units, onBroadcast) => { onBroadcast(SWAP); return SWAP; };
    await expect(purchase({ amountUsd: '0.50' }, deps)).rejects.toThrow('wallet still needs tUSD8');
    expect([...orders.values()][0]!.swap_tx).toBe(SWAP);
    expect(payer.pay).not.toHaveBeenCalled();
  });
});
