import type { BudgetView, OrderView, RawRecords } from '@axion402/core';

/** One saved policy decision, as GET /v1/agents/<name> returns it. */
export interface AgentDecision {
  id: number;
  order_id: string | null;
  amount_usd: string | null;
  decision: string;
  rule: string;
  reason: string;
  block_number: string | null;
  created_at: number;
}

/** GET /v1/agents/<name>: the agent's live agent rules plus what this server holds for it. */
export interface AgentResponse {
  agent: string;
  address: string | null;
  records: RawRecords;
  parent: { name: string; records: RawRecords | null } | null;
  block_number: string | null;
  budget: BudgetView | null;
  policy_error: { code: string; message: string; rule?: string } | null;
  orders: OrderView[];
  decisions: AgentDecision[];
}

/** GET /api/shop/receipts */
export interface ShopReceiptView {
  id: number;
  sku: string;
  amount_usd: string;
  approved: boolean;
  reason: string;
  card_last4: string | null;
  buyer: string | null;
  created_at: number;
}

/** The error body every API route returns. */
export interface ApiErrorBody {
  error?: { code?: string; message?: string; rule?: string; details?: Record<string, unknown> };
}
