import { MAX_ORDER_CENTS, MIN_ORDER_CENTS } from './constants';
import { formatUsd } from './money';
import { RECORD_KEYS, parseAgentRules, parseCeilingRules, type AgentRules, type CeilingRules, type RawRecords } from './records';

export type PolicyRule =
  | 'ok'
  | 'policy_missing'
  | 'policy_corrupt'
  | 'parent_paused'
  | 'agent_paused'
  | 'agent_on_hold'
  | 'amount_out_of_bounds'
  | 'card_cap'
  | 'daily_cap'
  | 'merchant_not_allowed'
  | 'velocity'
  | 'approval_required';

export type PolicyOutcome = 'approved' | 'pending_approval' | 'blocked';

export interface EffectiveLimits {
  cardCapCents: number;
  dailyCapCents: number;
  approveAboveCents: number | null;
  merchantHosts: string[] | null;
}

export interface PolicyDecision {
  decision: PolicyOutcome;
  rule: PolicyRule;
  reason: string;
  rules?: AgentRules;
  ceiling?: CeilingRules | null;
  limits?: EffectiveLimits;
}

export interface PolicyInput {
  amountCents: number;
  agent: RawRecords;
  parent: RawRecords | null;
  spentTodayCents: number;
  merchant?: string | null;
  bounds?: { minCents: number; maxCents: number };
  /** How many orders this agent made in the short window, and the most it may make. */
  velocity?: { ordersInWindow: number; limit: number; windowSeconds: number } | null;
}

export function effectiveLimits(rules: AgentRules, ceiling: CeilingRules | null): EffectiveLimits {
  const min = (a: number, b: number | null | undefined) => (b === null || b === undefined ? a : Math.min(a, b));
  const parentHosts = ceiling?.merchantHosts ?? null;
  const merchantHosts = rules.merchantHosts && parentHosts
    ? rules.merchantHosts.filter((host) => parentHosts.includes(host))
    : rules.merchantHosts ?? parentHosts;
  return {
    cardCapCents: min(rules.cardCapCents, ceiling?.cardCapCents),
    dailyCapCents: min(rules.dailyCapCents, ceiling?.dailyCapCents),
    approveAboveCents: rules.approveAboveCents,
    merchantHosts,
  };
}

/**
 * Decides one order from the agent's live ENS records. The first failing rule wins,
 * and anything missing or unreadable refuses (fail closed).
 */
export function evaluatePolicy(input: PolicyInput): PolicyDecision {
  const { amountCents, spentTodayCents } = input;
  const bounds = input.bounds ?? { minCents: MIN_ORDER_CENTS, maxCents: MAX_ORDER_CENTS };

  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    return blocked('amount_out_of_bounds', 'Amount must be a positive whole number of cents');
  }
  if (!Number.isSafeInteger(spentTodayCents) || spentTodayCents < 0) {
    return blocked('policy_corrupt', 'Could not read spend so far today');
  }

  const parsed = parseAgentRules(input.agent);
  if (!parsed.ok) return blocked(parsed.rule, parsed.reason);
  const rules = parsed.rules;

  const parsedCeiling = parseCeilingRules(input.parent);
  if (!parsedCeiling.ok) return blocked(parsedCeiling.rule, parsedCeiling.reason, { rules });
  const ceiling = parsedCeiling.rules;
  const limits = effectiveLimits(rules, ceiling);
  const ctx = { rules, ceiling, limits };

  if (ceiling?.status === 'paused') return blocked('parent_paused', 'The parent name has paused every agent under it', ctx);
  if (rules.status === 'paused') return blocked('agent_paused', `${RECORD_KEYS.status} is "paused"`, ctx);
  if (rules.hold) return blocked('agent_on_hold', `Agent is on hold: ${rules.hold}`, ctx);
  if (ceiling?.hold) return blocked('agent_on_hold', `Parent name is on hold: ${ceiling.hold}`, ctx);

  if (amountCents < bounds.minCents || amountCents > bounds.maxCents) {
    return blocked(
      'amount_out_of_bounds',
      `Orders must be between $${formatUsd(bounds.minCents)} and $${formatUsd(bounds.maxCents)}`,
      ctx,
    );
  }
  // A burst of orders in a short window is the shape of a loop or a prompt injection, not a plan.
  const velocity = input.velocity;
  if (velocity && velocity.limit > 0 && velocity.ordersInWindow >= velocity.limit) {
    return blocked(
      'velocity',
      `${velocity.ordersInWindow} orders in the last ${velocity.windowSeconds} seconds is the limit of ${velocity.limit}`,
      ctx,
    );
  }
  if (amountCents > limits.cardCapCents) {
    return blocked(
      'card_cap',
      `$${formatUsd(amountCents)} is over the per-card cap of $${formatUsd(limits.cardCapCents)}`,
      ctx,
    );
  }
  if (spentTodayCents + amountCents > limits.dailyCapCents) {
    return blocked(
      'daily_cap',
      `$${formatUsd(amountCents)} would take the last 24 hours to $${formatUsd(spentTodayCents + amountCents)}, over the daily cap of $${formatUsd(limits.dailyCapCents)}`,
      ctx,
    );
  }
  const merchant = input.merchant?.toLowerCase();
  if (limits.merchantHosts !== null && (!merchant || !limits.merchantHosts.includes(merchant))) {
    const reason = merchant
      ? `Merchant host "${merchant.slice(0, 120)}" is outside the ENS allowlist`
      : 'This order needs a merchant host from the ENS allowlist';
    return blocked('merchant_not_allowed', reason, ctx);
  }
  if (limits.approveAboveCents !== null && amountCents > limits.approveAboveCents) {
    return {
      decision: 'pending_approval',
      rule: 'approval_required',
      reason: `$${formatUsd(amountCents)} is over the approve-above amount of $${formatUsd(limits.approveAboveCents)}`,
      ...ctx,
    };
  }
  return { decision: 'approved', rule: 'ok', reason: 'Within every limit', ...ctx };
}

function blocked(
  rule: PolicyRule,
  reason: string,
  ctx: { rules?: AgentRules; ceiling?: CeilingRules | null; limits?: EffectiveLimits } = {},
): PolicyDecision {
  return { decision: 'blocked', rule, reason, ...ctx };
}
