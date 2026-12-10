/** Items sold by the demo shop. Prices in US cents. */
export const SHOP_PRODUCTS = [
  { sku: 'sticker-pack', name: 'Sticker pack', priceCents: 50 },
  { sku: 'coffee-mug', name: 'Coffee mug', priceCents: 800 },
  { sku: 'field-notebook', name: 'Field notebook', priceCents: 1200 },
  { sku: 'studio-headphones', name: 'Studio headphones', priceCents: 5000 },
] as const;

export type ShopSku = (typeof SHOP_PRODUCTS)[number]['sku'];

export function findShopProduct(sku: string) {
  return SHOP_PRODUCTS.find((p) => p.sku === sku) ?? null;
}

/** Illustrative gift voucher catalog. Availability depends on a fulfillment provider. */
export const VOUCHER_CATALOG = [
  { sku: 'amazon-us-25', brand: 'Amazon', description: 'Amazon.com gift card - $25', priceCents: 2500 },
  { sku: 'amazon-us-100', brand: 'Amazon', description: 'Amazon.com gift card - $100', priceCents: 10000 },
  { sku: 'stripe-us-10', brand: 'Stripe', description: 'Stripe gift card - $10', priceCents: 1000 },
  { sku: 'visa-prepaid-us-25', brand: 'Visa', description: 'Virtual Visa prepaid card - $25', priceCents: 2500 },
] as const;

/** Product id the mock provider records for an exact-amount Virtual Prepaid Visa card. */
export const VIRTUAL_VISA_PRODUCT_ID = 'Q24BD9EZ332JT';
export const VIRTUAL_VISA_BRAND = 'Virtual Visa';

/** How an order was fulfilled: a merchant's own gift card, or a generic prepaid Visa. */
export type FulfillmentRail = 'voucher' | 'virtual_card';

export interface VoucherBrand {
  key: string;
  brand: string;
  /** Words that identify this brand in a merchant name, host or SKU. */
  aliases: string[];
  /** Words that identify this brand in a product name. */
  productTerms: string[];
}

/** Brands we prefer to fulfil with their own gift card before falling back to a prepaid Visa. */
export const VOUCHER_BRANDS: VoucherBrand[] = [
  { key: 'amazon', brand: 'Amazon', aliases: ['amazon'], productTerms: ['amazon'] },
  { key: 'uber', brand: 'Uber', aliases: ['uber', 'ubereats'], productTerms: ['uber'] },
  { key: 'apple', brand: 'Apple', aliases: ['apple', 'itunes', 'appstore'], productTerms: ['apple', 'itunes'] },
  { key: 'stripe', brand: 'Stripe', aliases: ['stripe'], productTerms: ['stripe'] },
];

function words(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** The brand gift card this merchant, host or SKU asks for, or null when it has no own gift card. */
export function findVoucherBrand(merchantOrSku: string | null | undefined): VoucherBrand | null {
  if (!merchantOrSku) return null;
  const tokens = words(merchantOrSku);
  const compact = tokens.join('');
  return (
    VOUCHER_BRANDS.find((b) =>
      b.aliases.some((alias) => {
        const aliasTokens = words(alias);
        return aliasTokens.length > 1 ? compact.includes(aliasTokens.join('')) : tokens.includes(aliasTokens[0]!);
      }),
    ) ?? null
  );
}

function supportsAmount(product: CatalogProduct, amountUsd: number): boolean {
  const skus = product.skus ?? [];
  if (skus.length === 0) return true;
  return skus.some((s) => {
    const lower = s.min ?? s.min_value;
    const upper = s.max ?? s.max_value;
    const min = lower == null ? null : Number(lower);
    const max = upper == null ? null : Number(upper);
    if (s.currency_code && s.currency_code !== 'USD') return false;
    if (s.currency_codes && s.currency_codes.length > 0 && !s.currency_codes.includes('USD')) return false;
    if (min !== null && Number.isFinite(min) && amountUsd < min) return false;
    if (max !== null && Number.isFinite(max) && amountUsd > max) return false;
    return true;
  });
}

/** One product a reward supplier lists, with the amount limits it accepts. */
export interface CatalogProduct {
  id: string;
  name?: string;
  category?: string;
  countries?: Array<{ abbr: string }>;
  skus?: Array<{
    min?: number | string | null;
    max?: number | string | null;
    currency_code?: string | null;
    min_value?: number | string | null;
    max_value?: number | string | null;
    currency_codes?: string[] | null;
  }>;
}

/** True when the product can carry this exact USD amount. */
export function productSupportsAmount(product: CatalogProduct, amountUsd: number): boolean {
  return supportsAmount(product, amountUsd);
}
