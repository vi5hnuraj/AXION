export const ORDER_PHASES = [
  'awaiting_approval',
  'awaiting_payment',
  'paid',
  'ready',
  'refunded',
  'rejected',
  'expired',
  'failed',
] as const;

export type OrderPhase = (typeof ORDER_PHASES)[number];

/** Phases an order never leaves. */
export const TERMINAL_PHASES: readonly OrderPhase[] = ['ready', 'refunded', 'rejected', 'expired', 'failed'];

/** Phases that count toward the daily cap. Money may be committed or held in these. */
export const SPENDING_PHASES: readonly OrderPhase[] = ['awaiting_approval', 'awaiting_payment', 'paid', 'ready', 'failed'];

export const PRODUCTS = ['card', 'voucher'] as const;
export type Product = (typeof PRODUCTS)[number];

/** On-chain state of an order in AxionEscrow. */
export const ESCROW_STATE = { None: 0, Paid: 1, Settled: 2, Refunded: 3 } as const;
export type EscrowState = (typeof ESCROW_STATE)[keyof typeof ESCROW_STATE];

export function isTerminal(phase: OrderPhase): boolean {
  return TERMINAL_PHASES.includes(phase);
}
