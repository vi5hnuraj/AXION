import { centsToUsdcUnits, ESCROW_STATE, formatUsdcUnits, isTerminal, parseUsd, type OrderView } from '@axion402/core';
import type { Hex } from 'viem';
import type { AxionClient } from './client';
import type { Payer } from './chain';
import type { PurchaseRecord, PurchaseStore } from './store';

export interface PurchaseInput {
  /** Required for a new purchase; taken from the saved record when resuming. */
  amountUsd?: string;
  /** `voucher` buys a gift card or virtual prepaid Visa instead of a card. Default `card`. */
  product?: 'card' | 'voucher';
  /** Host of the shop the card is for. Checkout later sends the card only there. */
  merchant?: string;
  sku?: string;
  note?: string;
  /** Optional: one signed POST arrives when the order reaches a final phase. */
  webhookUrl?: string;
  /** Continue a purchase that stopped part-way, instead of starting a new one. */
  resumeKey?: string;
}

export interface PurchaseDeps {
  client: AxionClient;
  payer: Payer;
  store: PurchaseStore;
  /** Buys the missing tUSD8 (in base units) when the wallet is short. Without it, a short wallet stops the purchase. */
  swap?: (unitsNeeded: bigint, onBroadcast: (hash: Hex) => void) => Promise<Hex>;
  log?: (msg: string) => void;
  pollMs?: number;
  timeoutMs?: number;
  approvalTimeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Order -> (approval) -> swap if short -> pay escrow -> confirm -> wait for the card.
 * Every step is saved first, so running it again with the same key never pays twice:
 * the server returns the same order for the same key, and the escrow refuses a second payment.
 */
export async function purchase(input: PurchaseInput, d: PurchaseDeps): Promise<{ order: OrderView; record: PurchaseRecord }> {
  const log = d.log ?? (() => {});
  const pollMs = d.pollMs ?? 3_000;

  let rec = input.resumeKey ? d.store.load(input.resumeKey) : null;
  if (input.resumeKey && !rec) throw new Error(`No saved purchase ${input.resumeKey}`);
  if (!rec) {
    if (!input.amountUsd) throw new Error('amountUsd is required for a new purchase');
    rec = {
      key: crypto.randomUUID(),
      amount_usd: input.amountUsd,
      product: input.product ?? 'card',
      merchant: input.merchant ?? null,
      sku: input.sku ?? null,
      note: input.note ?? null,
      webhook_url: input.webhookUrl ?? null,
      order_id: null,
      phase: 'started',
      swap_tx: null,
      pay_tx: null,
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    d.store.save(rec);
  }
  const record = rec;
  const units = centsToUsdcUnits(parseUsd(record.amount_usd));

  const { order: created } = await d.client.createOrder(
    {
      amount_usd: record.amount_usd,
      product: record.product ?? 'card',
      ...(record.merchant ? { merchant: record.merchant } : {}),
      ...(record.sku ? { sku: record.sku } : {}),
      ...(record.note ? { note: record.note } : {}),
      ...(record.webhook_url ? { webhook_url: record.webhook_url } : {}),
    },
    record.key,
  );
  let order = created;
  const id = order.order_id;
  record.order_id = id;
  record.phase = order.phase;
  d.store.save(record);
  log(`order ${id.slice(0, 10)}… ${order.phase}`);

  if (order.phase === 'awaiting_approval') {
    log(`waiting for the owner to approve $${order.amount_usd}`);
    const until = Date.now() + (d.approvalTimeoutMs ?? 10 * 60_000);
    while (order.phase === 'awaiting_approval') {
      if (Date.now() > until) throw new Error(`Order ${id} is still waiting for approval; resume later with key ${record.key}`);
      await sleep(pollMs);
      order = await d.client.getOrder(id);
    }
    record.phase = order.phase;
    d.store.save(record);
  }

  if (order.phase === 'awaiting_payment') {
    const onChain = await d.payer.escrowState(id);
    if (onChain.state === ESCROW_STATE.None) {
      if (record.pay_tx && (await d.payer.txStatus(record.pay_tx)) === 'pending') {
        log('payment already sent; waiting for it');
        await d.payer.waitFor(record.pay_tx);
      } else {
        await payNow(order, units, record, d, log);
      }
    } else {
      log('escrow already shows this order paid');
    }
    order = await d.client.confirm(id, record.pay_tx ?? undefined);
  }

  const until = Date.now() + (d.timeoutMs ?? 5 * 60_000);
  while (!isTerminal(order.phase)) {
    if (Date.now() > until) throw new Error(`Order ${id} is still ${order.phase}; resume later with key ${record.key}`);
    await sleep(pollMs);
    order = await d.client.getOrder(id);
    if (order.phase !== record.phase) log(`order ${order.phase}`);
    record.phase = order.phase;
  }
  record.phase = order.phase;
  d.store.save(record);
  return { order, record };
}

async function payNow(order: OrderView, units: bigint, record: PurchaseRecord, d: PurchaseDeps, log: (m: string) => void) {
  const p = order.payment;
  if (!p) throw new Error('Order has no payment instructions');
  await d.payer.checkQuote(p, units);

  let balance = await d.payer.usdcBalance();
  if (balance < units && record.swap_tx) {
    const status = await d.payer.txStatus(record.swap_tx);
    if (status === 'unknown') throw new Error(`Uniswap funding status is unknown for ${record.swap_tx}; resume with key ${record.key}`);
    if (status === 'pending') {
      log(`waiting for existing Uniswap funding: ${record.swap_tx}`);
      await d.payer.waitFor(record.swap_tx);
    }
    if (status !== 'reverted') {
      balance = await d.payer.usdcBalance();
      if (balance < units) throw new Error(`Uniswap funding ${record.swap_tx} confirmed, but the wallet still needs tUSD8`);
    }
  }
  if (balance < units) {
    if (!d.swap) throw new Error(`Wallet holds ${balance} tUSD8 units, needs ${units}. Add tUSD8 or ETH to swap.`);
    const shortfall = units - balance;
    log(`funding the ${formatUsdcUnits(shortfall)} tUSD8 shortfall through Uniswap`);
    record.swap_tx = await d.swap(shortfall, (hash) => {
      record.swap_tx = hash;
      d.store.save(record);
    });
    d.store.save(record);
    if ((await d.payer.usdcBalance()) < units) throw new Error(`Uniswap funding ${record.swap_tx} confirmed, but the wallet still needs tUSD8`);
  }
  if ((await d.payer.allowance()) < units) {
    log('approving the escrow to take tUSD8 (once)');
    await d.payer.approveEscrow();
  }
  log(`paying ${order.amount_usd} tUSD8 into escrow`);
  record.pay_tx = await d.payer.pay(order.order_id, p);
  d.store.save(record);
  await d.payer.waitFor(record.pay_tx);
  log(`paid: ${record.pay_tx}`);
}
