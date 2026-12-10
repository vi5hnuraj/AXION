import {
  AxionError,
  ESCROW_STATE,
  MAX_ISSUE_ATTEMPTS,
  QUOTE_EXPIRY_GRACE_SECONDS,
  QUOTE_TTL_SECONDS,
  RECONCILE_THROTTLE_MS,
  AEVUM_CHAIN_ID,
  SIGNATURE_WINDOW_MS,
  SPENDING_PHASES,
  TERMINAL_PHASES,
  VIRTUAL_VISA_BRAND,
  VIRTUAL_VISA_PRODUCT_ID,
  approvalMessage,
  bodyHash,
  centsToUsdcUnits,
  effectiveLimits,
  evaluatePolicy,
  formatUsd,
  parseAgentRules,
  parseCeilingRules,
  parseUsd,
  type ApprovalBody,
  type BudgetView,
  type CardDetails,
  type CreateOrderBody,
  type DecisionView,
  type OrderPhase,
  type OrderView,
  type PolicyDecision,
  type Product,
} from '@axion402/core';
import { getAddress, isAddressEqual, keccak256, stringToHex, toHex, verifyMessage, type Address, type Hex } from 'viem';
import { randomBytes } from 'node:crypto';
import { listAgents } from './agents';
import type { Chain } from './chain';
import { withLease, type Db, type DbRow } from './db';
import type { AgentSnapshot, EnsReader } from './ens';
import type { Issuer } from './issuer/types';
import type { VoucherProvider } from './vouchers/types';
import { safeWebhookUrl, type WebhookDispatcher, type WebhookPayload } from './webhooks';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The window the velocity rule counts orders in. */
const VELOCITY_WINDOW_MS = 60 * 1000;
const APPROVAL_TTL_MS = 2 * 60 * 60 * 1000;
const TX_DROP_AFTER_MS = 3 * 60 * 1000;

export interface OrderRow {
  id: Hex;
  agent_name: string;
  agent_address: Address;
  product: Product;
  sku: string | null;
  merchant: string | null;
  note: string | null;
  webhook_url: string | null;
  amount_cents: number;
  amount_units: string;
  phase: OrderPhase;
  quote_expiry: number | null;
  quote_signature: Hex | null;
  idempotency_key: string;
  request_fingerprint: string;
  decision_id: number | null;
  pay_tx: Hex | null;
  settle_tx: Hex | null;
  settle_sent_at: number | null;
  refund_tx: Hex | null;
  refund_sent_at: number | null;
  issuer: string | null;
  card_token: string | null;
  card_last4: string | null;
  card_brand: string | null;
  card_exp_month: number | null;
  card_exp_year: number | null;
  reward_provider: string | null;
  reward_rail: 'voucher' | 'virtual_card' | null;
  reward_brand: string | null;
  reward_id: string | null;
  reward_link: string | null;
  reward_code: string | null;
  reward_product_id: string | null;
  issue_attempts: number;
  error: string | null;
  reconciled_at: number;
  created_at: number;
  updated_at: number;
}

/** Holds an agent in ENS when it keeps getting refused. Optional; see hold.ts. */
export interface HoldWriter {
  placeHold(agentName: string, reason: string): Promise<Hex | null>;
}

export interface OrderServiceDeps {
  db: Db;
  ens: EnsReader;
  chain: Chain | null;
  issuer: Issuer;
  /** Fulfils voucher orders. Missing means voucher orders cannot be issued. */
  vouchers?: VoucherProvider | null;
  /** Sends the signed order webhooks a buyer asks for with webhook_url. */
  webhooks?: WebhookDispatcher | null;
  service: string;
  /** Orders one agent may create per minute. 0 or missing turns the velocity rule off. */
  ordersPerMinute?: number;
  holdWriter?: HoldWriter | null;
  holdAfterRefusals?: number;
  now?: () => number;
  log?: (event: string, data: Record<string, unknown>) => void;
}

function toRow(o: DbRow): OrderRow {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return {
    id: String(o.id) as Hex,
    agent_name: String(o.agent_name),
    agent_address: String(o.agent_address) as Address,
    product: String(o.product) as Product,
    sku: str(o.sku),
    merchant: str(o.merchant),
    note: str(o.note),
    webhook_url: str(o.webhook_url),
    amount_cents: Number(o.amount_cents),
    amount_units: String(o.amount_units),
    phase: String(o.phase) as OrderPhase,
    quote_expiry: num(o.quote_expiry),
    quote_signature: str(o.quote_signature) as Hex | null,
    idempotency_key: String(o.idempotency_key),
    request_fingerprint: String(o.request_fingerprint),
    decision_id: num(o.decision_id),
    pay_tx: str(o.pay_tx) as Hex | null,
    settle_tx: str(o.settle_tx) as Hex | null,
    settle_sent_at: num(o.settle_sent_at),
    refund_tx: str(o.refund_tx) as Hex | null,
    refund_sent_at: num(o.refund_sent_at),
    issuer: str(o.issuer),
    card_token: str(o.card_token),
    card_last4: str(o.card_last4),
    card_brand: str(o.card_brand),
    card_exp_month: num(o.card_exp_month),
    card_exp_year: num(o.card_exp_year),
    reward_provider: str(o.reward_provider),
    reward_rail: str(o.reward_rail) as OrderRow['reward_rail'],
    reward_brand: str(o.reward_brand),
    reward_id: str(o.reward_id),
    reward_link: str(o.reward_link),
    reward_code: str(o.reward_code),
    reward_product_id: str(o.reward_product_id),
    issue_attempts: Number(o.issue_attempts ?? 0),
    error: str(o.error),
    reconciled_at: Number(o.reconciled_at ?? 0),
    created_at: Number(o.created_at),
    updated_at: Number(o.updated_at),
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const SPENDING_SQL = SPENDING_PHASES.map((p) => `'${p}'`).join(',');

export class OrderService {
  private readonly db: Db;
  private readonly now: () => number;
  private readonly log: (event: string, data: Record<string, unknown>) => void;

  constructor(private readonly d: OrderServiceDeps) {
    this.db = d.db;
    this.now = d.now ?? Date.now;
    this.log = d.log ?? ((event, data) => console.log(JSON.stringify({ event, ...data })));
  }

  private chain(): Chain {
    if (!this.d.chain) {
      throw new AxionError('not_configured', 'The escrow and operator key are not configured on this server');
    }
    return this.d.chain;
  }

  // ---------------------------------------------------------------- reads

  async load(id: string): Promise<OrderRow | null> {
    if (!/^0x[0-9a-fA-F]{64}$/.test(id)) return null;
    const r = await this.db.execute({ sql: 'SELECT * FROM orders WHERE id = ?', args: [id.toLowerCase()] });
    return r.rows[0] ? toRow(r.rows[0]) : null;
  }

  private async loadOwned(snapshot: AgentSnapshot, id: string): Promise<OrderRow> {
    const row = await this.load(id);
    if (!row || row.agent_name !== snapshot.name) throw new AxionError('not_found', 'No such order for this agent');
    return row;
  }

  /** Orders this agent created inside the velocity window, refused ones included. */
  async ordersInWindow(agentName: string): Promise<number> {
    const r = await this.db.execute({
      sql: 'SELECT COUNT(*) AS n FROM orders WHERE agent_name = ? AND created_at >= ?',
      args: [agentName, this.now() - VELOCITY_WINDOW_MS],
    });
    return Number(r.rows[0]?.n ?? 0);
  }

  private velocity(ordersInWindow: number) {
    const limit = this.d.ordersPerMinute ?? 0;
    return { ordersInWindow, limit, windowSeconds: VELOCITY_WINDOW_MS / 1000 };
  }

  async spentSince(agentName: string, since: number, excludeOrderId = ''): Promise<number> {
    const r = await this.db.execute({
      sql: `SELECT COALESCE(SUM(amount_cents), 0) AS spent FROM orders
            WHERE agent_name = ? AND created_at >= ? AND phase IN (${SPENDING_SQL}) AND id <> ?`,
      args: [agentName, since, excludeOrderId],
    });
    return Number(r.rows[0]?.spent ?? 0);
  }

  private async view(row: OrderRow, rewardBuyer?: Address | null): Promise<OrderView> {
    let decision: DecisionView | null = null;
    if (row.decision_id !== null) {
      const r = await this.db.execute({ sql: 'SELECT * FROM decisions WHERE id = ?', args: [row.decision_id] });
      const dr = r.rows[0];
      if (dr) {
        decision = {
          decision: String(dr.decision) as DecisionView['decision'],
          rule: String(dr.rule) as DecisionView['rule'],
          reason: String(dr.reason),
          block_number: dr.block_number === null ? null : String(dr.block_number),
          policy_hash: dr.policy_hash === null || dr.policy_hash === undefined ? null : String(dr.policy_hash),
        };
      }
    }
    const chain = this.d.chain;
    const payment =
      row.phase === 'awaiting_payment' && row.quote_signature && row.quote_expiry && chain
        ? {
            chain_id: chain.chainId,
            escrow: chain.escrow,
            token: chain.usdc,
            amount: row.amount_units,
            expiry: row.quote_expiry,
            signature: row.quote_signature,
            function: 'pay(bytes32,uint256,uint256,bytes)' as const,
          }
        : null;
    const card =
      row.phase === 'ready' && row.card_token
        ? {
            last4: row.card_last4 ?? '',
            brand: row.card_brand ?? 'VISA',
            exp_month: row.card_exp_month ?? 0,
            exp_year: row.card_exp_year ?? 0,
            issuer: row.issuer ?? this.d.issuer.name,
            test_mode: this.d.issuer.testMode,
          }
        : null;
    const canRedeem = rewardBuyer != null && isAddressEqual(rewardBuyer, row.agent_address);
    const voucher =
      row.phase === 'ready' && row.reward_id
        ? {
            rail: row.reward_rail ?? (row.reward_product_id === VIRTUAL_VISA_PRODUCT_ID ? 'virtual_card' : 'voucher'),
            brand: row.reward_brand ?? (row.reward_rail === 'virtual_card' ? VIRTUAL_VISA_BRAND : 'Gift card'),
            reward_id: row.reward_id,
            link: canRedeem ? row.reward_link : null,
            code: canRedeem ? row.reward_code : null,
            product_id: row.reward_product_id,
            provider: row.reward_provider ?? this.d.vouchers?.name ?? 'mock',
            test_mode: this.d.vouchers?.testMode ?? true,
          }
        : null;
    return {
      order_id: row.id,
      agent: row.agent_name,
      product: row.product,
      sku: row.sku,
      merchant: row.merchant,
      amount_usd: formatUsd(row.amount_cents),
      phase: row.phase,
      payment,
      card,
      voucher,
      tx: { pay: row.pay_tx, settle: row.settle_tx, refund: row.refund_tx },
      error: row.error,
      decision,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  // ---------------------------------------------------------------- agent API

  async create(
    snapshot: AgentSnapshot,
    body: CreateOrderBody,
    idempotencyKey: string | null,
  ): Promise<{ status: number; view: OrderView }> {
    if (!idempotencyKey || idempotencyKey.length > 255) {
      throw new AxionError('missing_idempotency_key', 'Send an Idempotency-Key header (max 255 characters)');
    }
    const chain = this.chain();
    const amountCents = parseUsd(body.amount_usd);
    const webhookUrl = body.webhook_url
      ? safeWebhookUrl(body.webhook_url, { allowPrivate: this.d.webhooks?.allowPrivate ?? false })
      : null;
    if (body.webhook_url && !webhookUrl) {
      throw new AxionError('invalid_webhook_url', 'webhook_url must be a public http(s) URL');
    }
    const fingerprint = bodyHash(canonicalJson(body));

    const replay = await this.findByIdempotency(snapshot.name, idempotencyKey);
    if (replay) return this.replayResult(replay, fingerprint, snapshot.address);

    const now = this.now();
    const since = now - DAY_MS;
    const spent = await this.spentSince(snapshot.name, since);
    const recent = await this.ordersInWindow(snapshot.name);
    const decision = evaluatePolicy({
      amountCents,
      agent: snapshot.records,
      parent: snapshot.parent,
      spentTodayCents: spent,
      merchant: body.merchant,
      velocity: this.velocity(recent),
    });
    const decisionId = await this.recordDecision(snapshot, amountCents, decision, null, body.merchant ?? null, recent);

    if (decision.decision === 'blocked') {
      await this.maybeHold(snapshot.name);
      throw new AxionError('policy_blocked', decision.reason, {
        rule: decision.rule,
        details: { block_number: snapshot.blockNumber?.toString() ?? null },
      });
    }

    const id = toHex(randomBytes(32));
    const amountUnits = centsToUsdcUnits(amountCents);
    let phase: OrderPhase = 'awaiting_approval';
    let quoteExpiry: number | null = null;
    let quoteSig: Hex | null = null;
    if (decision.decision === 'approved') {
      phase = 'awaiting_payment';
      quoteExpiry = Math.floor(now / 1000) + QUOTE_TTL_SECONDS;
      quoteSig = await chain.signQuote({
        orderId: id,
        payer: getAddress(snapshot.address!),
        amount: amountUnits,
        expiry: BigInt(quoteExpiry),
      });
    }

    const dailyCap = decision.limits!.dailyCapCents;
    let inserted;
    try {
      inserted = await this.db.execute({
        sql: `INSERT INTO orders (id, agent_name, agent_address, product, sku, merchant, note, webhook_url, amount_cents, amount_units,
                phase, quote_expiry, quote_signature, idempotency_key, request_fingerprint, decision_id, created_at, updated_at)
              SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
              WHERE (SELECT COALESCE(SUM(amount_cents), 0) FROM orders
                     WHERE agent_name = ? AND created_at >= ? AND phase IN (${SPENDING_SQL})) + ? <= ?`,
        args: [
          id,
          snapshot.name,
          getAddress(snapshot.address!),
          body.product,
          body.sku ?? null,
          body.merchant?.toLowerCase() ?? null,
          body.note ?? null,
          webhookUrl,
          amountCents,
          amountUnits.toString(),
          phase,
          quoteExpiry,
          quoteSig,
          idempotencyKey,
          fingerprint,
          decisionId,
          now,
          now,
          snapshot.name,
          since,
          amountCents,
          dailyCap,
        ],
      });
    } catch (e) {
      // Same idempotency key raced in from a parallel request.
      if (e instanceof Error && /UNIQUE/i.test(e.message)) {
        const again = await this.findByIdempotency(snapshot.name, idempotencyKey);
        if (again) return this.replayResult(again, fingerprint, snapshot.address);
      }
      throw e;
    }
    if (inserted.rowsAffected === 0) {
      await this.db.execute({
        sql: "UPDATE decisions SET decision = 'blocked', rule = 'daily_cap', reason = ? WHERE id = ?",
        args: ['Another order took the remaining daily budget at the same moment', decisionId],
      });
      throw new AxionError('policy_blocked', 'Another order took the remaining daily budget at the same moment', {
        rule: 'daily_cap',
      });
    }
    await this.db.execute({ sql: 'UPDATE decisions SET order_id = ? WHERE id = ?', args: [id, decisionId] });
    this.log('order_created', { order: id, agent: snapshot.name, amount_cents: amountCents, phase });

    const row = (await this.load(id))!;
    return { status: phase === 'awaiting_payment' ? 402 : 202, view: await this.view(row) };
  }

  private async findByIdempotency(agent: string, key: string): Promise<OrderRow | null> {
    const r = await this.db.execute({
      sql: 'SELECT * FROM orders WHERE agent_name = ? AND idempotency_key = ?',
      args: [agent, key],
    });
    return r.rows[0] ? toRow(r.rows[0]) : null;
  }

  private async replayResult(row: OrderRow, fingerprint: string, rewardBuyer: Address | null): Promise<{ status: number; view: OrderView }> {
    if (row.request_fingerprint !== fingerprint) {
      throw new AxionError('idempotency_conflict', 'This Idempotency-Key was already used with a different request');
    }
    const status = row.phase === 'awaiting_payment' ? 402 : row.phase === 'awaiting_approval' ? 202 : 200;
    return { status, view: await this.view(row, rewardBuyer) };
  }

  private async recordDecision(
    snapshot: AgentSnapshot,
    amountCents: number,
    decision: PolicyDecision,
    orderId: string | null,
    merchant: string | null = null,
    ordersInWindow = 0,
  ): Promise<number> {
    const r = await this.db.execute({
      sql: `INSERT INTO decisions (agent_name, order_id, amount_cents, decision, rule, reason, records_json, block_number, policy_hash, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        snapshot.name,
        orderId,
        amountCents,
        decision.decision,
        decision.rule,
        decision.reason,
        JSON.stringify({ agent: snapshot.records, parent: snapshot.parent }),
        snapshot.blockNumber?.toString() ?? null,
        this.policyHash(snapshot, amountCents, merchant, decision, ordersInWindow),
        this.now(),
      ],
    });
    return Number(r.lastInsertRowid);
  }

  /**
   * keccak256 of the rules the server used and the verdict it reached. Anyone can
   * recompute it from the agent row and the order, so a receipt cannot be edited later.
   */
  private policyHash(
    snapshot: AgentSnapshot,
    amountCents: number,
    merchant: string | null,
    decision: PolicyDecision,
    ordersInWindow: number,
  ): Hex {
    return keccak256(
      stringToHex(
        canonicalJson({
          agent: snapshot.name,
          address: snapshot.address,
          amount_cents: amountCents,
          merchant: merchant ? merchant.toLowerCase() : null,
          records: snapshot.records,
          parent: snapshot.parent,
          orders_in_window: ordersInWindow,
          decision: decision.decision,
          rule: decision.rule,
        }),
      ),
    );
  }

  async get(snapshot: AgentSnapshot, id: string): Promise<OrderView> {
    const row = await this.loadOwned(snapshot, id);
    return this.view(await this.advance(row.id, false), snapshot.address);
  }

  async confirm(snapshot: AgentSnapshot, id: string, txHash: Hex | undefined): Promise<OrderView> {
    const row = await this.loadOwned(snapshot, id);
    if (txHash && !row.pay_tx) {
      await this.db.execute({
        sql: 'UPDATE orders SET pay_tx = ?, updated_at = ? WHERE id = ? AND pay_tx IS NULL',
        args: [txHash.toLowerCase(), this.now(), row.id],
      });
    }
    return this.view(await this.advance(row.id, true), snapshot.address);
  }

  async card(snapshot: AgentSnapshot, id: string): Promise<CardDetails> {
    const row = await this.loadOwned(snapshot, id);
    if (row.phase !== 'ready' || !row.card_token) {
      throw new AxionError('not_ready', `Card is not ready; order is ${row.phase}`);
    }
    return this.d.issuer.getCardDetails(row.card_token);
  }

  async list(agentName: string, limit = 20): Promise<OrderView[]> {
    return this.listOrders(agentName, limit);
  }

  /** Orders for a dashboard agent: once its wallet is linked, only orders that wallet paid. */
  async listForAgent(agent: { ens_name: string; address: Address | null; claimed_at: number | null }, limit = 100): Promise<OrderView[]> {
    const wallet = agent.claimed_at !== null ? agent.address : null;
    return this.listOrders(agent.ens_name, limit, undefined, wallet);
  }

  async listForBuyer(snapshot: AgentSnapshot, limit = 20): Promise<OrderView[]> {
    return this.listOrders(snapshot.name, limit, snapshot.address);
  }

  /** The signed-in account must have a wallet-signed claim for the wallet recorded on the order. */
  async listForAccountOwner(userId: string, limit = 100): Promise<OrderView[]> {
    const agents = await listAgents({ db: this.db, now: this.now }, userId);
    const lists = await Promise.all(agents.map((agent) =>
      this.listOrders(
        agent.ens_name,
        limit,
        agent.claimed_at !== null ? agent.address : null,
        agent.claimed_at !== null ? agent.address : null,
      ),
    ));
    return lists.flat().sort((a, b) => b.created_at - a.created_at);
  }

  private async listOrders(agentName: string, limit: number, rewardBuyer?: Address | null, paidBy?: Address | null): Promise<OrderView[]> {
    const capped = Math.min(Math.max(limit, 1), 100);
    const r = paidBy
      ? await this.db.execute({
          sql: 'SELECT * FROM orders WHERE agent_name = ? AND lower(agent_address) = lower(?) ORDER BY created_at DESC LIMIT ?',
          args: [agentName, paidBy, capped],
        })
      : await this.db.execute({
          sql: 'SELECT * FROM orders WHERE agent_name = ? ORDER BY created_at DESC LIMIT ?',
          args: [agentName, capped],
        });
    return Promise.all(r.rows.map((row) => this.view(toRow(row), rewardBuyer)));
  }

  async budget(snapshot: AgentSnapshot): Promise<BudgetView> {
    const parsed = parseAgentRules(snapshot.records);
    if (!parsed.ok) throw new AxionError('policy_blocked', parsed.reason, { rule: parsed.rule });
    const ceiling = parseCeilingRules(snapshot.parent);
    if (!ceiling.ok) throw new AxionError('policy_blocked', ceiling.reason, { rule: ceiling.rule });
    const limits = effectiveLimits(parsed.rules, ceiling.rules);
    const spent = await this.spentSince(snapshot.name, this.now() - DAY_MS);
    const status =
      ceiling.rules?.status === 'paused' ? 'paused (parent)' : parsed.rules.status;
    return {
      agent: snapshot.name,
      address: snapshot.address!,
      status,
      hold: parsed.rules.hold ?? ceiling.rules?.hold ?? null,
      card_cap_usd: formatUsd(limits.cardCapCents),
      daily_cap_usd: formatUsd(limits.dailyCapCents),
      approve_above_usd: limits.approveAboveCents === null ? null : formatUsd(limits.approveAboveCents),
      merchant_hosts: limits.merchantHosts,
      spent_24h_usd: formatUsd(spent),
      remaining_24h_usd: formatUsd(Math.max(0, limits.dailyCapCents - spent)),
      block_number: snapshot.blockNumber?.toString() ?? null,
    };
  }

  /** Budget plus order counts, for GET /v1/usage. */
  async usage(snapshot: AgentSnapshot) {
    const budget = await this.budget(snapshot);
    const r = await this.db.execute({
      sql: 'SELECT phase, COUNT(*) AS n FROM orders WHERE agent_name = ? GROUP BY phase',
      args: [snapshot.name],
    });
    const count = (phase: OrderPhase) => {
      const hit = r.rows.find((row) => String(row.phase) === phase);
      return Number(hit?.n ?? 0);
    };
    return {
      budget,
      orders: {
        total: r.rows.reduce((sum, row) => sum + Number(row.n), 0),
        delivered: count('ready'),
        failed: count('failed'),
        refunded: count('refunded'),
        rejected: count('rejected'),
        expired: count('expired'),
        in_progress: count('awaiting_approval') + count('awaiting_payment') + count('paid'),
      },
    };
  }

  // ---------------------------------------------------------------- approvals

  async approval(id: string, body: ApprovalBody): Promise<OrderView> {
    const row = await this.load(id);
    if (!row) throw new AxionError('not_found', 'No such order');
    if (row.phase !== 'awaiting_approval') throw new AxionError('wrong_phase', `Order is ${row.phase}, not awaiting approval`);
    if (Math.abs(this.now() - body.timestamp) > SIGNATURE_WINDOW_MS) {
      throw new AxionError('stale_signature', 'Approval timestamp is outside the allowed window', {
        details: { server_time: this.now() },
      });
    }
    const snapshot = await this.d.ens.readAgent(row.agent_name);
    const parsed = parseAgentRules(snapshot.records);
    if (!parsed.ok) throw new AxionError('policy_blocked', parsed.reason, { rule: parsed.rule });
    const approver = parsed.rules.approver;
    if (!approver) throw new AxionError('not_approver', `${row.agent_name} has no axion.approver record`);
    if (isAddressEqual(approver, row.agent_address)) {
      throw new AxionError('not_approver', 'The agent cannot approve its own orders');
    }
    const message = approvalMessage({
      service: this.d.service,
      orderId: row.id,
      decision: body.decision,
      timestamp: body.timestamp,
    });
    const ok = await verifyMessage({ address: approver, message, signature: body.signature as Hex }).catch(() => false);
    if (!ok) throw new AxionError('not_approver', 'Signature is not from the address in axion.approver');
    const used = await this.db.execute({
      sql: 'INSERT INTO used_signatures (signature, created_at) VALUES (?, ?) ON CONFLICT(signature) DO NOTHING',
      args: [body.signature.toLowerCase(), this.now()],
    });
    if (used.rowsAffected === 0) throw new AxionError('replayed_signature', 'This approval was already used');

    if (body.decision === 'reject') {
      await this.transition(row.id, ['awaiting_approval'], 'rejected', { error: 'rejected_by_approver' });
      this.log('order_rejected', { order: row.id, by: approver });
      return this.view((await this.load(row.id))!);
    }

    // Approve: check the rules again, now, except the approval threshold itself.
    const spentOthers = await this.spentSince(row.agent_name, this.now() - DAY_MS, row.id);
    const decision = evaluatePolicy({
      amountCents: row.amount_cents,
      agent: snapshot.records,
      parent: snapshot.parent,
      spentTodayCents: spentOthers,
      merchant: row.merchant,
    });
    if (decision.decision === 'blocked') {
      await this.recordDecision(snapshot, row.amount_cents, decision, row.id, row.merchant, await this.ordersInWindow(row.agent_name));
      await this.transition(row.id, ['awaiting_approval'], 'rejected', { error: `blocked_at_approval: ${decision.rule}` });
      throw new AxionError('policy_blocked', decision.reason, { rule: decision.rule });
    }
    const expiry = Math.floor(this.now() / 1000) + QUOTE_TTL_SECONDS;
    const signature = await this.chain().signQuote({
      orderId: row.id,
      payer: row.agent_address,
      amount: BigInt(row.amount_units),
      expiry: BigInt(expiry),
    });
    const moved = await this.transition(row.id, ['awaiting_approval'], 'awaiting_payment', {
      quote_expiry: expiry,
      quote_signature: signature,
    });
    if (!moved) throw new AxionError('wrong_phase', 'Order changed while approving');
    this.log('order_approved', { order: row.id, by: approver });
    return this.view((await this.load(row.id))!);
  }

  // ---------------------------------------------------------------- lifecycle

  private async transition(
    id: string,
    from: OrderPhase[],
    to: OrderPhase,
    set: Record<string, string | number | null> = {},
  ): Promise<boolean> {
    const cols = Object.keys(set);
    const r = await this.db.execute({
      sql: `UPDATE orders SET phase = ?, updated_at = ?${cols.map((c) => `, ${c} = ?`).join('')}
            WHERE id = ? AND phase IN (${from.map(() => '?').join(',')})`,
      args: [to, this.now(), ...cols.map((c) => set[c]!), id, ...from],
    });
    if (r.rowsAffected === 0) return false;
    this.log('order_phase', { order: id, from, to, ...set });
    if (TERMINAL_PHASES.includes(to)) await this.afterTerminal(id);
    return true;
  }

  /** Sends the buyer's webhook once, when the order reaches a final phase. */
  private async afterTerminal(id: string): Promise<void> {
    const dispatcher = this.d.webhooks;
    if (!dispatcher) return;
    try {
      const row = await this.load(id);
      if (!row || !row.webhook_url) return;
      const view = await this.view(row);
      const payload: WebhookPayload = {
        event: `order.${row.phase}`,
        order_id: row.id,
        status: row.phase === 'ready' ? 'delivered' : row.phase,
        phase: row.phase,
        amount_usd: view.amount_usd,
        agent: row.agent_name,
        merchant: row.merchant,
        products: { sku: row.sku, product: row.product },
        card: view.card
          ? { last4: view.card.last4, brand: view.card.brand, exp_month: view.card.exp_month, exp_year: view.card.exp_year, test_mode: view.card.test_mode }
          : null,
        voucher: view.voucher ? { brand: view.voucher.brand, reward_id: view.voucher.reward_id } : null,
        tx: view.tx,
        error: row.error,
        sent_at: this.now(),
      };
      if (await dispatcher.queue(row.id, row.webhook_url, payload)) await dispatcher.flush(5);
    } catch (e) {
      this.log('webhook_failed', { order: id, error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Sends any webhook that is due now. Called by the cron job and by the dashboard. */
  async flushWebhooks(limit = 10): Promise<{ sent: number; failed: number }> {
    const dispatcher = this.d.webhooks;
    if (!dispatcher) return { sent: 0, failed: 0 };
    const r = await dispatcher.flush(limit);
    return { sent: r.sent, failed: r.failed };
  }

  private async patch(id: string, set: Record<string, string | number | null>, where = '1 = 1'): Promise<boolean> {
    const cols = Object.keys(set);
    const r = await this.db.execute({
      sql: `UPDATE orders SET updated_at = ?${cols.map((c) => `, ${c} = ?`).join('')} WHERE id = ? AND ${where}`,
      args: [this.now(), ...cols.map((c) => set[c]!), id],
    });
    return r.rowsAffected > 0;
  }

  /**
   * Moves an order forward using the escrow contract as the source of truth.
   * Safe to call any number of times, from any request; one caller works an order at a time.
   */
  async advance(id: string, force: boolean): Promise<OrderRow> {
    const row = await this.load(id);
    if (!row) throw new AxionError('not_found', 'No such order');
    if (TERMINAL_PHASES.includes(row.phase)) return row;
    if (row.phase === 'awaiting_approval') {
      if (this.now() - row.created_at > APPROVAL_TTL_MS) {
        await this.transition(row.id, ['awaiting_approval'], 'rejected', { error: 'approval_expired' });
        return (await this.load(id))!;
      }
      return row;
    }
    if (!force && this.now() - row.reconciled_at < RECONCILE_THROTTLE_MS) return row;

    await withLease(this.db, `order:${row.id}`, () => this.step(row.id), { ttlMs: 60_000, waitMs: force ? 5_000 : 0 });
    return (await this.load(id))!;
  }

  private async step(id: string): Promise<void> {
    let o = (await this.load(id))!;
    await this.patch(o.id, { reconciled_at: this.now() });
    const chain = this.chain();
    const onchain = await chain.readOrder(o.id);

    if (o.phase === 'awaiting_payment') {
      if (onchain.state === ESCROW_STATE.None) {
        const nowSec = Math.floor(this.now() / 1000);
        if (o.quote_expiry !== null && nowSec > o.quote_expiry + QUOTE_EXPIRY_GRACE_SECONDS) {
          await this.transition(o.id, ['awaiting_payment'], 'expired', { error: 'quote_expired_unpaid' });
        }
        return;
      }
      if (!isAddressEqual(onchain.payer, o.agent_address) || onchain.amount.toString() !== o.amount_units) {
        await this.transition(o.id, ['awaiting_payment'], 'failed', { error: 'payment_mismatch' });
        return;
      }
      await this.transition(o.id, ['awaiting_payment'], 'paid');
      o = (await this.load(id))!;
    }

    if (o.phase !== 'paid') return;

    if (onchain.state === ESCROW_STATE.Refunded) {
      // The money went back (by us, or by the payer after the delay), so no card may stay usable.
      if (o.card_token) await this.d.issuer.closeCard(o.card_token).catch(() => undefined);
      await this.transition(o.id, ['paid'], 'refunded', { error: o.error ?? 'refunded_on_chain' });
      return;
    }
    if (onchain.state === ESCROW_STATE.Settled) {
      if (o.card_token || o.reward_id) await this.transition(o.id, ['paid'], 'ready');
      else await this.transition(o.id, ['paid'], 'failed', { error: o.product === 'voucher' ? 'settled_without_reward' : 'settled_without_card' });
      return;
    }
    if (onchain.state !== ESCROW_STATE.Paid) return;

    // A refund is in flight: wait for it, or resend if it was dropped.
    if (o.refund_tx) {
      const status = await chain.txStatus(o.refund_tx);
      const stale = this.now() - (o.refund_sent_at ?? 0) > TX_DROP_AFTER_MS;
      if (status === 'reverted' || (status === 'unknown' && stale)) {
        await this.patch(o.id, { refund_tx: null, refund_sent_at: null });
      }
      return;
    }

    if (!o.card_token && !o.reward_id) {
      // Re-check the owner's rules before money turns into a card or a voucher.
      let snapshot: AgentSnapshot;
      try {
        snapshot = await this.d.ens.readAgent(o.agent_name);
      } catch {
        return; // ENS unreachable: issue nothing, try again later.
      }
      const stop = await this.stopReason(snapshot, o);
      if (stop) {
        await this.startRefund(o, stop);
        return;
      }
      if (o.product === 'voucher') {
        o = await this.issueVoucher(o);
        if (!o.reward_id) return;
      } else {
        try {
          const card = await this.d.issuer.createCard({
            idempotencyKey: o.id,
            amountCents: o.amount_cents,
            memo: `axion402 ${o.id}`,
          });
          await this.patch(
            o.id,
            {
              issuer: card.issuer,
              card_token: card.token,
              card_last4: card.last4,
              card_brand: card.brand,
              card_exp_month: card.exp_month,
              card_exp_year: card.exp_year,
            },
            'card_token IS NULL',
          );
          o = (await this.load(id))!;
          this.log('card_issued', { order: o.id, issuer: card.issuer, last4: card.last4 });
        } catch (e) {
          const attempts = o.issue_attempts + 1;
          const message = e instanceof Error ? e.message.slice(0, 200) : String(e);
          await this.patch(o.id, { issue_attempts: attempts, error: `issuer: ${message}` });
          this.log('card_issue_failed', { order: o.id, attempts, error: message });
          if (attempts >= MAX_ISSUE_ATTEMPTS) await this.startRefund({ ...o, issue_attempts: attempts }, 'issuer_failed');
          return;
        }
      }
    }

    if (!o.settle_tx) {
      const hash = await chain.sendSettle(o.id);
      await this.patch(o.id, { settle_tx: hash, settle_sent_at: this.now() }, 'settle_tx IS NULL');
      this.log('settle_sent', { order: o.id, tx: hash });
      return;
    }
    const status = await chain.txStatus(o.settle_tx);
    const stale = this.now() - (o.settle_sent_at ?? 0) > TX_DROP_AFTER_MS;
    if (status === 'reverted' || (status === 'unknown' && stale)) {
      await this.patch(o.id, { settle_tx: null, settle_sent_at: null });
    }
  }

  /** Buys a gift voucher (or prepaid reward) for a paid order. Returns the order's current row. */
  private async issueVoucher(o: OrderRow): Promise<OrderRow> {
    const provider = this.d.vouchers;
    try {
      if (!provider) throw new Error('no voucher provider configured');
      const reward = await provider.createReward({
        idempotencyKey: o.id,
        amountCents: o.amount_cents,
        sku: o.sku,
        merchant: o.merchant,
      });
      await this.patch(
        o.id,
        {
          reward_provider: reward.provider,
          reward_rail: reward.rail,
          reward_brand: reward.brand,
          reward_id: reward.id,
          reward_link: reward.link,
          reward_code: reward.code,
          reward_product_id: reward.product_id,
        },
        'reward_id IS NULL',
      );
      this.log('voucher_issued', { order: o.id, provider: reward.provider, reward: reward.id });
    } catch (e) {
      const attempts = o.issue_attempts + 1;
      const message = e instanceof Error ? e.message.slice(0, 200) : String(e);
      await this.patch(o.id, { issue_attempts: attempts, error: `voucher: ${message}` });
      this.log('voucher_issue_failed', { order: o.id, attempts, error: message });
      if (attempts >= MAX_ISSUE_ATTEMPTS) await this.startRefund({ ...o, issue_attempts: attempts }, 'voucher_failed');
    }
    return (await this.load(o.id))!;
  }

  /** Why an already-paid order must not get a card, or null if it may. */
  private async stopReason(snapshot: AgentSnapshot, o: OrderRow): Promise<string | null> {
    if (!snapshot.address || !isAddressEqual(snapshot.address, o.agent_address)) return 'agent_address_changed';
    const decision = evaluatePolicy({
      amountCents: o.amount_cents,
      agent: snapshot.records,
      parent: snapshot.parent,
      spentTodayCents: await this.spentSince(o.agent_name, this.now() - DAY_MS, o.id),
      merchant: o.merchant,
    });
    // A quote may already have been released through the approval flow.
    if (decision.decision !== 'blocked') return null;

    const decisionId = await this.recordDecision(
      snapshot,
      o.amount_cents,
      decision,
      o.id,
      o.merchant,
      await this.ordersInWindow(o.agent_name),
    );
    await this.patch(o.id, { decision_id: decisionId });
    if (decision.rule === 'policy_missing' || decision.rule === 'policy_corrupt') {
      return `rules_unreadable: ${decision.rule}`;
    }
    return `${decision.rule}_before_issue`;
  }

  private async startRefund(o: OrderRow, reason: string): Promise<void> {
    if (o.card_token) {
      await this.d.issuer.closeCard(o.card_token).catch(() => undefined);
    }
    const hash = await this.chain().sendRefund(o.id);
    await this.patch(o.id, { refund_tx: hash, refund_sent_at: this.now(), error: reason }, 'refund_tx IS NULL');
    this.log('refund_sent', { order: o.id, tx: hash, reason });
  }

  /** Moves every open order forward. Used by the scheduled job and the dashboard. */
  async reconcileOpen(limit = 25): Promise<{ checked: number; errors: number }> {
    const r = await this.db.execute({
      sql: `SELECT id FROM orders WHERE phase IN ('awaiting_approval', 'awaiting_payment', 'paid')
            ORDER BY reconciled_at ASC LIMIT ?`,
      args: [limit],
    });
    let errors = 0;
    for (const row of r.rows) {
      try {
        await this.advance(String(row.id), false);
      } catch (e) {
        errors++;
        this.log('reconcile_error', { order: String(row.id), error: e instanceof Error ? e.message : String(e) });
      }
    }
    return { checked: r.rows.length, errors };
  }

  // ---------------------------------------------------------------- holds

  private async maybeHold(agentName: string): Promise<void> {
    const writer = this.d.holdWriter;
    const n = this.d.holdAfterRefusals ?? 0;
    if (!writer || n <= 0) return;
    const r = await this.db.execute({
      sql: 'SELECT decision, rule FROM decisions WHERE agent_name = ? ORDER BY id DESC LIMIT ?',
      args: [agentName, n],
    });
    if (r.rows.length < n) return;
    const allBlocked = r.rows.every((row) => row.decision === 'blocked' && !String(row.rule).startsWith('agent_'));
    if (!allBlocked) return;
    try {
      const tx = await writer.placeHold(agentName, `${n} refused orders in a row`);
      this.log('hold_placed', { agent: agentName, tx });
    } catch (e) {
      this.log('hold_failed', { agent: agentName, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---------------------------------------------------------------- public views

  async decisions(agentName: string, limit = 20, paidBy?: Address | null) {
    const capped = Math.min(Math.max(limit, 1), 100);
    const r = paidBy
      ? await this.db.execute({
          sql: 'SELECT * FROM decisions WHERE agent_name = ? AND order_id IN (SELECT id FROM orders WHERE agent_name = ? AND lower(agent_address) = lower(?)) ORDER BY id DESC LIMIT ?',
          args: [agentName, agentName, paidBy, capped],
        })
      : await this.db.execute({
          sql: 'SELECT * FROM decisions WHERE agent_name = ? ORDER BY id DESC LIMIT ?',
          args: [agentName, capped],
        });
    return r.rows.map((d) => ({
      id: Number(d.id),
      order_id: d.order_id === null ? null : String(d.order_id),
      amount_usd: d.amount_cents === null ? null : formatUsd(Number(d.amount_cents)),
      decision: String(d.decision),
      rule: String(d.rule),
      reason: String(d.reason),
      block_number: d.block_number === null ? null : String(d.block_number),
      policy_hash: d.policy_hash === null || d.policy_hash === undefined ? null : String(d.policy_hash),
      created_at: Number(d.created_at),
    }));
  }
}

export const DEFAULT_CHAIN_ID = AEVUM_CHAIN_ID;
