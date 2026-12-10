import type { OrderView } from '@axion402/core';

export interface OrderStatusPillProps {
  phase: string;
  product: OrderView['product'];
}

const phaseLabels: Record<string, string> = {
  awaiting_approval: 'Needs approval',
  awaiting_payment: 'Awaiting payment',
  paid: 'Paid, issuing card',
  ready: 'Card ready',
  failed: 'Failed',
  refund_pending: 'Refund pending',
  refunded: 'Refunded',
  rejected: 'Rejected',
  expired: 'Expired',
};

const phaseDot: Record<string, string> = {
  awaiting_approval: 'bg-amber-400',
  awaiting_payment: 'bg-zinc-400 animate-pulse',
  paid: 'bg-yellow-400 animate-pulse',
  ready: 'bg-green-500',
  failed: 'bg-red-500',
  refund_pending: 'bg-sky-400 animate-pulse',
  refunded: 'bg-sky-500',
  rejected: 'bg-red-500',
  expired: 'bg-zinc-500',
};

const rewardPhaseLabels: Record<string, string> = {
  paid: 'Paid, issuing reward',
  ready: 'Reward ready',
};

export default function OrderStatusPill({ phase, product }: OrderStatusPillProps) {
  const rewardLabel = product === 'voucher' ? rewardPhaseLabels[phase] : undefined;
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full border border-zinc-700 px-2.5 py-0.5 text-xs font-medium">
      <span className={`mr-1.5 h-2 w-2 rounded-full ${phaseDot[phase] ?? 'bg-zinc-500'}`} />
      {rewardLabel ?? phaseLabels[phase] ?? phase}
    </span>
  );
}
