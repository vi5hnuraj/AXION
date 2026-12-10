import {
  AxionError,
  HEADERS,
  requestMessage,
  type BudgetView,
  type CardDetails,
  type CreateOrderBody,
  type OrderView,
  type SwapPrepareView,
} from '@axion402/core';
import type { Hex } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';

export interface ClientOptions {
  /** API base URL, e.g. https://axion402.vercel.app */
  baseUrl: string;
  /** The service's ENS name; part of every signature. */
  service: string;
  /** The agent's ENS name. */
  agent: string;
  account: PrivateKeyAccount;
  fetch?: typeof fetch;
}

export interface CatalogView {
  cards: Array<{ sku: string; name: string; amount_usd: string }>;
  vouchers: Array<{ sku: string; brand: string; description: string; amount_usd: string; available?: boolean }>;
}

/** Talks to the Axion402 API. Every request is signed by the agent wallet; there are no API keys. */
export class AxionClient {
  private readonly fetch: typeof fetch;
  /** Server clock minus ours, learned from a stale_signature reply. */
  private clockSkewMs = 0;

  constructor(private readonly o: ClientOptions) {
    this.fetch = o.fetch ?? globalThis.fetch.bind(globalThis);
  }

  get agent(): string {
    return this.o.agent;
  }

  get service(): string {
    return this.o.service;
  }

  get baseUrl(): string {
    return this.o.baseUrl;
  }

  /** Creates an order. 402 means a payable quote; 202 means it waits for the owner's approval. */
  async createOrder(body: CreateOrderBody, idempotencyKey: string): Promise<{ status: number; order: OrderView }> {
    const { status, body: order } = await this.request<OrderView>('POST', '/v1/orders', body, idempotencyKey, [402, 202]);
    return { status, order };
  }

  async getOrder(id: Hex): Promise<OrderView> {
    return (await this.request<OrderView>('GET', `/v1/orders/${id}`)).body;
  }

  async confirm(id: Hex, txHash?: Hex): Promise<OrderView> {
    return (await this.request<OrderView>('POST', `/v1/orders/${id}/confirm`, txHash ? { tx_hash: txHash } : {})).body;
  }

  async card(id: Hex): Promise<CardDetails> {
    return (await this.request<CardDetails>('GET', `/v1/orders/${id}/card`)).body;
  }

  async listOrders(): Promise<OrderView[]> {
    return (await this.request<{ orders: OrderView[] }>('GET', '/v1/orders')).body.orders;
  }

  async budget(): Promise<BudgetView> {
    return (await this.request<BudgetView>('GET', '/v1/budget')).body;
  }

  async swapPrepare(amountUnits: bigint): Promise<SwapPrepareView> {
    return (await this.request<SwapPrepareView>('POST', '/v1/swap/prepare', { amount_units: amountUnits.toString() })).body;
  }

  async catalog(): Promise<CatalogView> {
    const res = await this.fetch(new URL('/v1/catalog', this.o.baseUrl));
    return this.parse<CatalogView>(res, []).then((r) => r.body);
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    idempotencyKey?: string,
    okStatuses: number[] = [],
  ): Promise<{ status: number; body: T }> {
    for (let attempt = 0; ; attempt++) {
      const raw = body === undefined ? '' : JSON.stringify(body);
      const timestamp = Date.now() + this.clockSkewMs;
      const signature = await this.o.account.signMessage({
        message: requestMessage({ service: this.o.service, agent: this.o.agent, method, path, timestamp, idempotencyKey, body: raw }),
      });
      const headers: Record<string, string> = {
        [HEADERS.agent]: this.o.agent,
        [HEADERS.timestamp]: String(timestamp),
        [HEADERS.signature]: signature,
      };
      if (raw) headers['content-type'] = 'application/json';
      if (idempotencyKey) headers[HEADERS.idempotency] = idempotencyKey;
      const res = await this.fetch(new URL(path, this.o.baseUrl), { method, headers, body: method === 'GET' ? undefined : raw });
      try {
        return await this.parse<T>(res, okStatuses);
      } catch (e) {
        const serverTime = e instanceof AxionError && e.code === 'stale_signature' ? Number(e.details?.server_time) : NaN;
        if (attempt === 0 && Number.isFinite(serverTime)) {
          this.clockSkewMs = serverTime - Date.now();
          continue;
        }
        throw e;
      }
    }
  }

  private async parse<T>(res: Response, okStatuses: number[]): Promise<{ status: number; body: T }> {
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new AxionError('internal', `Unexpected ${res.status} reply from the service`, { details: { body: text.slice(0, 200) } });
    }
    if (res.ok || okStatuses.includes(res.status)) return { status: res.status, body: data as T };
    throw AxionError.fromBody(res.status, data);
  }
}
