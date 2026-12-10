import {
  ApprovalBody,
  AxionError,
  ConfirmBody,
  CreateOrderBody,
  HEADERS,
  MAX_ORDER_CENTS,
  SHOP_PRODUCTS,
  SwapPrepareBody,
  VOUCHER_CATALOG,
  centsToUsdcUnits,
  formatUsd,
} from '@axion402/core';
import type { Hex } from 'viem';
import { authenticateAgent, pruneSignatures } from './auth';
import type { AppContext } from './context';
import { normalizeName } from './ens';
import { errorResponse, json, parseJson } from './http';
import { paidAccess } from './paid';

const MAX_BODY_BYTES = 64 * 1024;
const ORDER_ID = '(0x[0-9a-fA-F]{64})';

type Handler = (ctx: AppContext, req: Request, params: string[], raw: string) => Promise<Response>;

const agent = (ctx: AppContext, req: Request, raw: string) =>
  authenticateAgent(req, raw, { db: ctx.db, ens: ctx.ens, service: ctx.service, now: ctx.now });

const routes: Array<[string, RegExp, Handler]> = [
  ['GET', /^\/v1\/health$/, async (ctx) =>
    json(200, {
      ok: true,
      service: ctx.service,
      chain_id: ctx.chain?.chainId ?? null,
      escrow: ctx.chain?.escrow ?? null,
      usdc: ctx.chain?.usdc ?? null,
      operator: ctx.chain?.operator ?? null,
      issuer: ctx.issuer.name,
      voucher_provider: ctx.vouchers.name,
      test_mode: ctx.issuer.testMode,
      swap: Boolean(ctx.uniswap),
    })],

  ['GET', /^\/v1\/catalog$/, async (ctx) =>
    json(200, {
      cards: SHOP_PRODUCTS.map((p) => ({ sku: p.sku, name: p.name, amount_usd: formatUsd(p.priceCents) })),
      vouchers: VOUCHER_CATALOG.map((v) => ({
        sku: v.sku,
        brand: v.brand,
        description: v.description,
        amount_usd: formatUsd(v.priceCents),
        available: Boolean(ctx.vouchers),
      })),
    })],

  // The paid endpoint: a signed access token buys this read, no wallet signature needed.
  ['GET', /^\/v1\/paid\/access$/, async (ctx, req) => {
    const url = new URL(req.url);
    const token = (req.headers.get('x-access-token') ?? url.searchParams.get('token') ?? '').trim();
    return json(200, await paidAccess(ctx, token));
  }],

  ['POST', /^\/v1\/orders$/, async (ctx, req, _p, raw) => {
    const snapshot = await agent(ctx, req, raw);
    const body = CreateOrderBody.parse(parseJson(raw));
    const { status, view } = await ctx.orders.create(snapshot, body, req.headers.get(HEADERS.idempotency));
    return json(status, view);
  }],

  ['GET', /^\/v1\/orders$/, async (ctx, req, _p, raw) => {
    const snapshot = await agent(ctx, req, raw);
    const limit = Number(new URL(req.url).searchParams.get('limit') ?? 20);
    return json(200, { orders: await ctx.orders.listForBuyer(snapshot, Number.isFinite(limit) ? limit : 20) });
  }],

  ['GET', new RegExp(`^/v1/orders/${ORDER_ID}$`), async (ctx, req, [id], raw) => {
    const snapshot = await agent(ctx, req, raw);
    return json(200, await ctx.orders.get(snapshot, id!));
  }],

  ['POST', new RegExp(`^/v1/orders/${ORDER_ID}/confirm$`), async (ctx, req, [id], raw) => {
    const snapshot = await agent(ctx, req, raw);
    const body = ConfirmBody.parse(parseJson(raw));
    return json(200, await ctx.orders.confirm(snapshot, id!, body.tx_hash as Hex | undefined));
  }],

  // Older name for the same call, kept so existing agent code keeps working.
  ['POST', new RegExp(`^/v1/orders/${ORDER_ID}/confirm-payment$`), async (ctx, req, [id], raw) => {
    const snapshot = await agent(ctx, req, raw);
    const body = ConfirmBody.parse(parseJson(raw));
    return json(200, await ctx.orders.confirm(snapshot, id!, body.tx_hash as Hex | undefined));
  }],

  ['GET', new RegExp(`^/v1/orders/${ORDER_ID}/card$`), async (ctx, req, [id], raw) => {
    const snapshot = await agent(ctx, req, raw);
    return json(200, await ctx.orders.card(snapshot, id!));
  }],

  ['POST', new RegExp(`^/v1/orders/${ORDER_ID}/approval$`), async (ctx, _req, [id], raw) => {
    const body = ApprovalBody.parse(parseJson(raw));
    return json(200, await ctx.orders.approval(id!, body));
  }],

  ['GET', /^\/v1\/budget$/, async (ctx, req, _p, raw) => {
    const snapshot = await agent(ctx, req, raw);
    return json(200, await ctx.orders.budget(snapshot));
  }],

  // /v1/usage returns the budget and the order counts in one read.
  ['GET', /^\/v1\/usage$/, async (ctx, req, _p, raw) => {
    const snapshot = await agent(ctx, req, raw);
    return json(200, await ctx.orders.usage(snapshot));
  }],

  // Signed like every agent request, so only registered agents can spend our Uniswap API quota.
  ['POST', /^\/v1\/swap\/prepare$/, async (ctx, req, _p, raw) => {
    const snapshot = await agent(ctx, req, raw);
    if (!ctx.uniswap) throw new AxionError('not_configured', 'Swaps are not enabled on this server');
    const body = SwapPrepareBody.parse(parseJson(raw));
    const units = BigInt(body.amount_units);
    if (units <= 0n || units > centsToUsdcUnits(MAX_ORDER_CENTS)) throw new AxionError('invalid_amount', 'Swap amount is out of range');
    return json(200, await ctx.uniswap.prepareSwap(snapshot.address!, units));
  }],

  ['GET', /^\/v1\/agents\/([^/]+)$/, async (ctx, _req, [rawName]) => {
    const name = normalizeName(decodeURIComponent(rawName!));
    const snapshot = await ctx.ens.readAgent(name);
    let budget = null;
    let policyError = null;
    if (snapshot.address) {
      try {
        budget = await ctx.orders.budget(snapshot);
      } catch (e) {
        policyError = e instanceof AxionError ? e.toBody().error : { code: 'internal', message: 'unreadable' };
      }
    }
    return json(200, {
      agent: name,
      address: snapshot.address,
      records: snapshot.records,
      parent: snapshot.parentName ? { name: snapshot.parentName, records: snapshot.parent } : null,
      block_number: snapshot.blockNumber?.toString() ?? null,
      budget,
      policy_error: policyError,
      orders: await ctx.orders.list(name, 25),
      decisions: await ctx.orders.decisions(name, 25),
    });
  }],
];

export type RouteExtension = [string, RegExp, Handler];

/** Builds the /v1 request handler. Extra routes (swap, shop) are added by the caller. */
export function createRouter(getCtx: () => Promise<AppContext>, extra: RouteExtension[] = []) {
  const table = [...routes, ...extra];
  return async function handle(req: Request): Promise<Response> {
    try {
      const url = new URL(req.url);
      const method = req.method.toUpperCase();
      const matches = table.filter(([, re]) => re.test(url.pathname));
      if (matches.length === 0) throw new AxionError('not_found', `No route for ${url.pathname}`);
      const match = matches.find(([m]) => m === method);
      if (!match) return json(405, new AxionError('invalid_request', `${method} is not allowed here`).toBody());
      const raw = method === 'GET' ? '' : await req.text();
      if (raw.length > MAX_BODY_BYTES) throw new AxionError('invalid_request', 'Body is too large');
      const ctx = await getCtx();
      if (Math.random() < 0.02) void pruneSignatures(ctx.db).catch(() => undefined);
      const params = match[1].exec(url.pathname)!.slice(1);
      return await match[2](ctx, req, params, raw);
    } catch (e) {
      return errorResponse(e);
    }
  };
}
