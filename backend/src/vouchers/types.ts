import type { FulfillmentRail } from '@axion402/core';

/** A gift voucher or prepaid reward, fetched from a voucher supplier. */
export interface VoucherReward {
  /** The rail that fulfilled the order. */
  rail: FulfillmentRail;
  /** Amazon, Uber, Apple, Stripe, … or "Virtual Visa". */
  brand: string;
  /** The supplier's reward id. */
  id: string;
  /** Redemption link the recipient opens to claim the reward. */
  link: string | null;
  /** The redemption code, when the supplier returns one directly. */
  code: string | null;
  /** The supplier's product id that was ordered. */
  product_id: string | null;
  provider: string;
  /** True for sandbox rewards. Every implementation in this repo gives test rewards only. */
  test_mode: boolean;
}

export interface CreateVoucherInput {
  /** Our order id, sent as the supplier's external id so a retry cannot create a second reward. */
  idempotencyKey: string;
  amountCents: number;
  sku?: string | null;
  /** The website or brand the agent wants to pay; decides gift card vs prepaid Visa. */
  merchant?: string | null;
}

/** A voucher supplier. Every implementation in this repo issues test rewards only. */
export interface VoucherProvider {
  readonly name: string;
  readonly testMode: boolean;
  createReward(input: CreateVoucherInput): Promise<VoucherReward>;
}
