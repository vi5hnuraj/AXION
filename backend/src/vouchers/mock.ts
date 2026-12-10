import { findVoucherBrand, VIRTUAL_VISA_BRAND, VIRTUAL_VISA_PRODUCT_ID, type FulfillmentRail } from '@axion402/core';
import { randomUUID } from 'node:crypto';
import type { CreateVoucherInput, VoucherProvider, VoucherReward } from './types';

/**
 * A simulated voucher supplier for local runs. It makes the same rail
 * choice as the real adapter (brand gift card when the merchant has one, else a Virtual Visa
 * card) and returns a fake reward id and redemption link, so the whole flow can be exercised.
 */
export class MockVoucherProvider implements VoucherProvider {
  readonly name = 'mock';
  readonly testMode = true;
  private readonly rewards = new Map<string, VoucherReward>();

  async createReward(input: CreateVoucherInput): Promise<VoucherReward> {
    const existing = this.rewards.get(input.idempotencyKey.toLowerCase());
    if (existing) return existing;

    const brand = findVoucherBrand(input.merchant ?? input.sku);
    const rail: FulfillmentRail = brand ? 'voucher' : 'virtual_card';
    const id = `mock_reward_${randomUUID()}`;
    const reward: VoucherReward = {
      rail,
      brand: brand?.brand ?? VIRTUAL_VISA_BRAND,
      id,
      link: `https://gift.test/redeem/${id}`,
      code: rail === 'virtual_card' ? null : `MOCK-${id.slice(-8).toUpperCase()}`,
      product_id: rail === 'virtual_card' ? VIRTUAL_VISA_PRODUCT_ID : (input.sku ?? `mock-${brand!.key}`),
      provider: this.name,
      test_mode: true,
    };
    this.rewards.set(input.idempotencyKey.toLowerCase(), reward);
    return reward;
  }
}
