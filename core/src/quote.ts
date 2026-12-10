import type { Address, Hex } from 'viem';

/** EIP-712 types for the payment quote AevumPay checks. Must match INVOICE_TYPEHASH. */
export const QUOTE_TYPES = {
  Quote: [
    { name: 'orderId', type: 'bytes32' },
    { name: 'payer', type: 'address' },
    { name: 'amount', type: 'uint256' },
    { name: 'expiry', type: 'uint256' },
  ],
} as const;

export interface QuoteMessage {
  orderId: Hex;
  payer: Address;
  amount: bigint;
  expiry: bigint;
}

export function quoteDomain(chainId: number, escrow: Address) {
  return { name: 'AevumPay', version: '1', chainId, verifyingContract: escrow } as const;
}

export function quoteTypedData(chainId: number, escrow: Address, message: QuoteMessage) {
  return {
    domain: quoteDomain(chainId, escrow),
    types: QUOTE_TYPES,
    primaryType: 'Quote' as const,
    message,
  };
}
