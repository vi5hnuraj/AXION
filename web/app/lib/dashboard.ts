import { AxionError, AEVUM_CHAIN_ID, type BudgetView, type OrderView, type UserView } from '@axion402/core';
import { getSessionUser, walletBalances, type AppContext, type OwnedAgent, type WalletBalances } from '@axion402/backend';
import { timeAgo } from '@/app/lib/format';
import { SESSION_COOKIE, readCookie } from '@/app/lib/session';
import type { AgentDecision } from '@/app/lib/types';
import type { AgentState, DayPoint, SetupStep } from '@/app/lib/agent-state';

// Server-only helpers for the signed-in dashboard. Everything here reads the account's own agents:
// their rows in the database, their live agent rules and their wallets on Aevum.

/** The signed-in user for an API request, or a not_signed_in error. */
export async function requireUser(ctx: AppContext, req: Request): Promise<UserView> {
  const user = await getSessionUser(ctx, readCookie(req.headers.get('cookie'), SESSION_COOKIE));
  if (!user) throw new AxionError('not_signed_in', 'Sign in first');
  return user;
}

export { STATE_LABEL, type AgentState, type SetupStep, type DayPoint } from '@/app/lib/agent-state';

export interface AgentStatus {
  agent: OwnedAgent;
  state: AgentState;
  steps: SetupStep[];
  /** The address the agent name points at, if any. */
  ens_address: string | null;
  /** The limits in effect, when the agent rules parse. */
  budget: BudgetView | null;
  /** Why the agent rules do not work yet, in plain words. */
  rules_problem: string | null;
  balances: WalletBalances | null;
  block_number: string | null;
}

/** Reads the agent row and its wallet to say how far an agent has got and what it can spend. */
export async function agentStatus(ctx: AppContext, agent: OwnedAgent): Promise<AgentStatus> {
  let ensAddress: string | null = null;
  let budget: BudgetView | null = null;
  let rulesProblem: string | null = null;
  let blockNumber: string | null = null;
  try {
    const snapshot = await ctx.ens.readAgent(agent.ens_name);
    ensAddress = snapshot.address;
    blockNumber = snapshot.blockNumber?.toString() ?? null;
    if (!snapshot.address) {
      rulesProblem = `${agent.ens_name} has no wallet linked yet.`;
    } else if (agent.address && snapshot.address.toLowerCase() !== agent.address.toLowerCase()) {
      rulesProblem = `${agent.ens_name} points at a different wallet.`;
    } else {
      try {
        budget = await ctx.orders.budget(snapshot);
      } catch (e) {
        rulesProblem = e instanceof AxionError ? e.message : 'The agent rules cannot be read as rules.';
      }
    }
  } catch {
    rulesProblem = 'The agent limits could not be read just now.';
  }

  const balances = agent.address ? await walletBalances(ctx.cfg, agent.address) : null;
  const connected = agent.address !== null;
  const rulesOk = connected && budget !== null;
  const hasGas = balances !== null && Number(balances.eth) > 0;
  const hasUsdc = balances !== null && Number(balances.usdc) > 0;
  const canSwap = ctx.cfg.CHAIN_ID === AEVUM_CHAIN_ID && ctx.uniswap !== null;
  const funded = hasGas && (hasUsdc || canSwap);
  const paused = budget !== null && budget.status !== 'active';

  const state: AgentState = !connected ? 'waiting' : !rulesOk ? 'needs_rules' : paused ? 'paused' : !funded ? 'needs_funds' : 'ready';

  const held = (b: WalletBalances) => `${trim(b.usdc)} tUSD8 · ${trim(b.eth, 4)} tQDAY`;
  let fundingDetail = 'Send tUSD8 for purchases and tQDAY for gas.';
  if (balances) {
    fundingDetail = `Now ${held(balances)}. ${fundingDetail}`;
    if (funded) fundingDetail = hasUsdc ? held(balances) : `${held(balances)}. Send tUSD8 before the agent pays: there is no swap on Aevum.`;
    else if (hasUsdc) fundingDetail = `Now ${held(balances)}. Send tQDAY to cover gas.`;
    else if (hasGas) fundingDetail = `Now ${held(balances)}. Send tUSD8 for purchases.`;
  }
  const steps: SetupStep[] = [
    {
      key: 'handshake',
      title: connected ? 'Handshake complete' : 'Waiting for the agent’s handshake',
      detail: connected
        ? `The agent redeemed its setup code${agent.claimed_at ? ` ${timeAgo(agent.claimed_at)}` : ''}.`
        : 'Paste the one-liner into the agent. This list updates by itself.',
      done: connected,
    },
    {
      key: 'wallet',
      title: 'Agent wallet created',
      detail: connected ? `${agent.address}` : 'The agent makes its own wallet and signs the setup code with it. The key never leaves its machine.',
      done: connected,
    },
    {
      key: 'rules',
      title: 'Limits saved in the dashboard',
      detail: rulesOk
        ? `${agent.ens_name} is enrolled · $${budget!.card_cap_usd} a card · $${budget!.daily_cap_usd} a day.`
        : connected
          ? (rulesProblem ?? 'Save the wallet address and limits on the agent row.')
          : 'Once the wallet exists, link it with the setup code.',
      done: rulesOk,
    },
    {
      key: 'funded',
      title: funded ? 'Funded' : 'Awaiting deposit',
      detail: fundingDetail,
      done: funded,
    },
    {
      key: 'active',
      title: 'Active',
      detail:
        state === 'ready'
          ? 'Buying test cards within its limits.'
          : paused
            ? 'Paused. New orders are refused until the status is active again.'
            : 'Turns on when the steps above are done.',
      done: state === 'ready',
    },
  ];

  return { agent, state, steps, ens_address: ensAddress, budget, rules_problem: rulesProblem, balances, block_number: blockNumber };
}

export function trim(value: string, places = 2): string {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(places) : value;
}

const IN_FLIGHT = new Set(['awaiting_approval', 'awaiting_payment', 'paid', 'refund_pending']);
const SETTLED_ATTEMPT = new Set(['ready', 'failed', 'refunded', 'refund_pending', 'rejected']);

export function isInFlight(phase: string): boolean {
  return IN_FLIGHT.has(phase);
}

/** Orders across the account's agents, newest first. */
export async function accountOrders(ctx: AppContext, agents: OwnedAgent[], perAgent = 100): Promise<OrderView[]> {
  const lists = await Promise.all(agents.map((a) => ctx.orders.listForAgent(a, perAgent)));
  return lists.flat().sort((a, b) => b.created_at - a.created_at);
}

export interface AccountDecision extends AgentDecision {
  agent: string;
}

export async function accountDecisions(ctx: AppContext, agents: OwnedAgent[], perAgent = 100): Promise<AccountDecision[]> {
  const lists = await Promise.all(
    agents.map(async (a) => (await ctx.orders.decisions(a.ens_name, perAgent, a.claimed_at !== null ? a.address : null)).map((d) => ({ ...d, agent: a.ens_name }) as AccountDecision)),
  );
  return lists.flat().sort((a, b) => b.created_at - a.created_at);
}

const DAY = 24 * 60 * 60 * 1000;

/** Spend on delivered cards per day for the last `days` days, oldest first. */
export function spendByDay(orders: OrderView[], now: number, days = 14): DayPoint[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const first = start.getTime() - (days - 1) * DAY;
  const points: DayPoint[] = Array.from({ length: days }, (_, i) => {
    const d = new Date(first + i * DAY);
    return { day: `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, ts: d.getTime(), usd: 0, cards: 0 };
  });
  for (const o of orders) {
    if (o.phase !== 'ready' || o.created_at < first) continue;
    const i = Math.floor((o.created_at - first) / DAY);
    if (i >= 0 && i < days) {
      points[i]!.usd += Number(o.amount_usd);
      points[i]!.cards += 1;
    }
  }
  return points;
}

export interface Overview {
  spend24h: number;
  delivered24h: number;
  spend7d: number;
  orders7d: number;
  successRate7d: number | null;
  attempted7d: number;
  inFlight: number;
  awaitingApproval: number;
  topAgents: { name: string; usd: number }[];
}

export function overview(orders: OrderView[], now: number): Overview {
  const day = orders.filter((o) => o.created_at > now - DAY);
  const week = orders.filter((o) => o.created_at > now - 7 * DAY);
  const delivered = (list: OrderView[]) => list.filter((o) => o.phase === 'ready');
  const sum = (list: OrderView[]) => list.reduce((s, o) => s + Number(o.amount_usd), 0);
  const attempted = week.filter((o) => SETTLED_ATTEMPT.has(o.phase));
  const byAgent = new Map<string, number>();
  for (const o of delivered(week)) byAgent.set(o.agent, (byAgent.get(o.agent) ?? 0) + Number(o.amount_usd));
  return {
    spend24h: sum(delivered(day)),
    delivered24h: delivered(day).length,
    spend7d: sum(delivered(week)),
    orders7d: week.length,
    successRate7d: attempted.length ? delivered(attempted).length / attempted.length : null,
    attempted7d: attempted.length,
    inFlight: orders.filter((o) => isInFlight(o.phase)).length,
    awaitingApproval: orders.filter((o) => o.phase === 'awaiting_approval').length,
    topAgents: [...byAgent.entries()].map(([name, usd]) => ({ name, usd })).sort((a, b) => b.usd - a.usd).slice(0, 5),
  };
}

export function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** The phase to show: a paid order whose refund is already on chain reads as refunding. */
export function shownPhase(o: OrderView): string {
  return o.phase === 'paid' && o.tx.refund ? 'refund_pending' : o.phase;
}

export type Outcome = 'delivered' | 'in_flight' | 'refunded' | 'failed';

export function outcomeOf(phase: string): Outcome {
  if (phase === 'ready') return 'delivered';
  if (phase === 'refunded' || phase === 'refund_pending') return 'refunded';
  if (isInFlight(phase)) return 'in_flight';
  return 'failed';
}

export interface Analytics {
  days: number;
  orders: number;
  spend: number;
  delivered: number;
  avgCard: number | null;
  successRate: number | null;
  attempted: number;
  decisions: number;
  refused: number;
  byAgent: { name: string; usd: number; cards: number }[];
  byShop: { host: string; usd: number; cards: number }[];
  outcomes: Record<Outcome, number>;
  refusalsByRule: { rule: string; count: number }[];
  points: DayPoint[];
}

/** Spend and outcomes for the account over the last `days` days. */
export function analytics(orders: OrderView[], decisions: AccountDecision[], now: number, days: number): Analytics {
  const from = now - days * DAY;
  const inRange = orders.filter((o) => o.created_at > from);
  const delivered = inRange.filter((o) => o.phase === 'ready');
  const spend = delivered.reduce((s, o) => s + Number(o.amount_usd), 0);
  const attempted = inRange.filter((o) => SETTLED_ATTEMPT.has(o.phase));

  const group = (key: (o: OrderView) => string) => {
    const totals = new Map<string, { usd: number; cards: number }>();
    for (const o of delivered) {
      const k = key(o);
      const t = totals.get(k) ?? { usd: 0, cards: 0 };
      t.usd += Number(o.amount_usd);
      t.cards += 1;
      totals.set(k, t);
    }
    return [...totals.entries()].sort((a, b) => b[1].usd - a[1].usd).slice(0, 8);
  };

  const outcomes: Record<Outcome, number> = { delivered: 0, in_flight: 0, refunded: 0, failed: 0 };
  for (const o of inRange) outcomes[outcomeOf(shownPhase(o))] += 1;

  const recent = decisions.filter((d) => d.created_at > from);
  const refused = recent.filter((d) => d.decision !== 'approved');
  const byRule = new Map<string, number>();
  for (const d of refused) byRule.set(d.rule, (byRule.get(d.rule) ?? 0) + 1);

  return {
    days,
    orders: inRange.length,
    spend,
    delivered: delivered.length,
    avgCard: delivered.length ? spend / delivered.length : null,
    successRate: attempted.length ? attempted.filter((o) => o.phase === 'ready').length / attempted.length : null,
    attempted: attempted.length,
    decisions: recent.length,
    refused: refused.length,
    byAgent: group((o) => o.agent).map(([name, t]) => ({ name, ...t })),
    byShop: group((o) => o.merchant ?? 'No shop named').map(([host, t]) => ({ host, ...t })),
    outcomes,
    refusalsByRule: [...byRule.entries()].map(([rule, count]) => ({ rule, count })).sort((a, b) => b.count - a.count),
    points: spendByDay(orders, now, days),
  };
}

/** Plain words for the rule behind a decision. */
export const RULE_LABEL: Record<string, string> = {
  ok: 'Within limits',
  policy_missing: 'No limits saved',
  policy_corrupt: 'Rules unreadable',
  parent_paused: 'Parent name paused',
  agent_paused: 'Agent paused',
  agent_on_hold: 'Agent on hold',
  amount_out_of_bounds: 'Amount out of range',
  velocity: 'Too many orders too fast',
  card_cap: 'Over the per-card cap',
  daily_cap: 'Over the daily cap',
  merchant_not_allowed: 'Shop not allowed',
  approval_required: 'Needs approval',
};
