import { z } from 'zod';
import type { Address, Hex } from 'viem';
import type { OrderPhase, Product } from './phases';
import type { PolicyOutcome, PolicyRule } from './policy';

const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'expected 32-byte hex');
const hexSig = z.string().regex(/^0x[0-9a-fA-F]+$/, 'expected hex');

// ---- Request bodies ----

export const CreateOrderBody = z.object({
  amount_usd: z.string().max(16),
  product: z.enum(['card', 'voucher']).default('card'),
  sku: z.string().max(64).optional(),
  /** Host of the shop the card is for, e.g. "axion402.vercel.app". The SDK only sends the card there. */
  merchant: z.string().max(253).optional(),
  note: z.string().max(280).optional(),
  /** Optional: one signed POST arrives when the order reaches a final phase. */
  webhook_url: z.string().url().max(2048).optional(),
});
export type CreateOrderBody = z.infer<typeof CreateOrderBody>;

export const ConfirmBody = z.object({
  tx_hash: hex32.optional(),
});
export type ConfirmBody = z.infer<typeof ConfirmBody>;

export const ApprovalBody = z.object({
  decision: z.enum(['approve', 'reject']),
  timestamp: z.number().int(),
  signature: hexSig,
});
export type ApprovalBody = z.infer<typeof ApprovalBody>;

export const SwapPrepareBody = z.object({
  /** USDC wanted, in base units (6 decimals). */
  amount_units: z.string().regex(/^\d{1,18}$/),
});
export type SwapPrepareBody = z.infer<typeof SwapPrepareBody>;

export const ShopCheckoutBody = z.object({
  sku: z.string().max(64),
  pan: z.string().regex(/^\d{12,19}$/),
  cvv: z.string().regex(/^\d{3,4}$/),
  exp_month: z.number().int().min(1).max(12),
  exp_year: z.number().int().min(2024).max(2100),
  buyer: z.string().max(255).optional(),
});
export type ShopCheckoutBody = z.infer<typeof ShopCheckoutBody>;

// Accounts for the website: a username, an email and a password.
const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254, 'Email is too long'));

export const SignupBody = z
  .object({
    username: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_]{3,24}$/, 'Use 3 to 24 letters, numbers or underscores'),
    email,
    password: z.string().min(8, 'Use at least 8 characters').max(200, 'Use at most 200 characters'),
    confirm_password: z.string(),
  })
  .refine((b) => b.password === b.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match' });
export type SignupBody = z.infer<typeof SignupBody>;

export const LoginBody = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(200),
});
export type LoginBody = z.infer<typeof LoginBody>;

/** A signed-up user as the website sees them. Never carries the password or its hash. */
export interface UserView {
  id: string;
  username: string;
  email: string;
  created_at: number;
}

// ---- Responses ----

export interface PaymentInstructions {
  chain_id: number;
  escrow: Address;
  token: Address;
  /** USDC base units, decimal string. */
  amount: string;
  /** Unix seconds after which the escrow refuses this quote. */
  expiry: number;
  signature: Hex;
  function: 'pay(bytes32,uint256,uint256,bytes)';
}

export interface MaskedCard {
  last4: string;
  brand: string;
  exp_month: number;
  exp_year: number;
  issuer: string;
  /** True for sandbox or simulated cards. Always true in this build. */
  test_mode: boolean;
}

export interface CardDetails extends MaskedCard {
  pan: string;
  cvv: string;
}

/** A redeemed gift voucher or prepaid reward, as the voucher provider returned it. */
export interface VoucherReward {
  /** Brand Gift Card when the merchant has its own gift card, else a Virtual Prepaid Visa card. */
  rail: 'voucher' | 'virtual_card';
  /** Amazon, Uber, Apple, Stripe, … or "Virtual Visa". */
  brand: string;
  /** The provider's reward id. */
  reward_id: string;
  /** Redemption link the recipient opens to claim the reward. */
  link: string | null;
  /** The redemption code, when the provider returns one directly. */
  code: string | null;
  /** The provider's product id that was ordered. */
  product_id: string | null;
  provider: string;
  /** True for sandbox or simulated rewards. */
  test_mode: boolean;
}

export interface DecisionView {
  decision: PolicyOutcome;
  rule: PolicyRule;
  reason: string;
  block_number: string | null;
  /** Hash of the rules and the verdict the server used, so a receipt can be checked later. */
  policy_hash?: string | null;
}

export interface OrderView {
  order_id: Hex;
  agent: string;
  product: Product;
  sku: string | null;
  merchant: string | null;
  amount_usd: string;
  phase: OrderPhase;
  payment: PaymentInstructions | null;
  card: MaskedCard | null;
  voucher: VoucherReward | null;
  tx: { pay: Hex | null; settle: Hex | null; refund: Hex | null };
  error: string | null;
  decision: DecisionView | null;
  created_at: number;
  updated_at: number;
}

export interface BudgetView {
  agent: string;
  address: Address;
  status: string;
  hold: string | null;
  card_cap_usd: string;
  daily_cap_usd: string;
  approve_above_usd: string | null;
  /** Effective allowed hosts, or null when neither ENS name restricts checkout destinations. */
  merchant_hosts: string[] | null;
  spent_24h_usd: string;
  remaining_24h_usd: string;
  block_number: string | null;
}

export interface SwapPrepareView {
  tx: { to: Address; data: Hex; value: string; chain_id: number; gas_limit: string | null };
  quote: { amount_in_wei: string; amount_out_units: string; route: string };
}

export interface ShopCheckoutView {
  approved: boolean;
  reason: string;
  sku: string;
  amount_usd: string;
  issuer: string;
  test_mode: boolean;
}
