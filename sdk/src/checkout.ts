import type { ShopCheckoutView } from '@axion402/core';
import type { Hex } from 'viem';
import type { AxionClient } from './client';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface CheckoutInput {
  orderId: Hex;
  /** The shop's JSON checkout endpoint. Its host must be the merchant named when the card was bought. */
  checkoutUrl: string;
  sku: string;
}

/**
 * Sends the card to the merchant's checkout and returns only the result.
 * The card number goes from the API to the merchant inside this function and is never returned,
 * so a model calling this tool never sees it.
 */
export async function checkout(client: AxionClient, input: CheckoutInput, fetchImpl: typeof fetch = fetch): Promise<ShopCheckoutView> {
  const order = await client.getOrder(input.orderId);
  if (order.phase !== 'ready') throw new Error(`Card is not ready (order is ${order.phase})`);
  if (!order.merchant) throw new Error('This card was bought without a merchant, so checkout cannot send it anywhere');

  const url = new URL(input.checkoutUrl);
  if (url.host.toLowerCase() !== order.merchant.toLowerCase()) {
    throw new Error(`This card is for ${order.merchant}; refusing to send it to ${url.host}`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname))) {
    throw new Error('Checkout needs https');
  }

  const card = await client.card(input.orderId);
  const res = await fetchImpl(url, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sku: input.sku,
      pan: card.pan,
      cvv: card.cvv,
      exp_month: card.exp_month,
      exp_year: card.exp_year,
      buyer: client.agent,
    }),
  });
  const body = (await res.json().catch(() => null)) as ShopCheckoutView | { error?: { message?: string } } | null;
  if (!body || !('approved' in body)) {
    const msg = body && 'error' in body ? body.error?.message : undefined;
    throw new Error(`Checkout failed (${res.status})${msg ? `: ${msg}` : ''}`);
  }
  return body;
}
