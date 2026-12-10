import { describe, expect, it } from 'vitest';
import { VIRTUAL_VISA_PRODUCT_ID, findVoucherBrand, productSupportsAmount } from './catalog';

describe('findVoucherBrand', () => {
  it('matches brands in hosts, brand names and catalog SKUs', () => {
    expect(findVoucherBrand('amazon')?.brand).toBe('Amazon');
    expect(findVoucherBrand('www.amazon.com')?.brand).toBe('Amazon');
    expect(findVoucherBrand('amazon-us-25')?.brand).toBe('Amazon');
    expect(findVoucherBrand('Uber Eats')?.brand).toBe('Uber');
    expect(findVoucherBrand('https://www.apple.com/shop')?.brand).toBe('Apple');
    expect(findVoucherBrand('stripe-us-10')?.brand).toBe('Stripe');
  });

  it('does not match unrelated sites', () => {
    expect(findVoucherBrand('example.com')).toBeNull();
    expect(findVoucherBrand('pineapple.example')).toBeNull();
    expect(findVoucherBrand(null)).toBeNull();
  });
});

describe('productSupportsAmount', () => {
  const product = {
    id: 'P-AMAZON',
    name: 'Amazon.com Gift Card',
    category: 'Gift Cards',
    skus: [{ min_value: 5, max_value: 200, currency_codes: ['USD'] }],
  };

  it('accepts an amount inside the listed range', () => {
    expect(productSupportsAmount(product, 25)).toBe(true);
  });

  it('refuses an amount outside the range or in another currency', () => {
    expect(productSupportsAmount(product, 4)).toBe(false);
    expect(productSupportsAmount(product, 500)).toBe(false);
    expect(productSupportsAmount({ ...product, skus: [{ min: 1, max: 100, currency_code: 'GBP' }] }, 25)).toBe(false);
  });

  it('accepts any amount when the product lists no denomination limits', () => {
    expect(productSupportsAmount({ id: 'OPEN' }, 25)).toBe(true);
  });
});

describe('virtual Visa fallback', () => {
  it('has a stable product id for the exact-amount prepaid card', () => {
    expect(VIRTUAL_VISA_PRODUCT_ID).toBe('Q24BD9EZ332JT');
  });
});
