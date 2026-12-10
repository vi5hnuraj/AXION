import { defineChain } from 'viem';

export const PROTOCOL = 'aevumpay';
export const PROTOCOL_VERSION = 'v1';

/** QDay Aevum Testnet. */
export const AEVUM_CHAIN_ID = 44005;
export const AEVUM_RPC_URL = 'https://rpc-test.qday.info';
export const AEVUM_EXPLORER = 'https://explorer-test.qday.info';
/** tUSD8, the testnet stablecoin on Aevum (6 decimals). */
export const TUSD8 = '0x456569838f1d43009A91ebA4263147Afd7233483' as const;
export const TOKEN_DECIMALS = 6;
export const TOKEN_SYMBOL = 'tUSD8';

export const AEVUM_CHAIN = defineChain({
  id: AEVUM_CHAIN_ID,
  name: 'QDay Aevum Testnet',
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: { default: { http: [AEVUM_RPC_URL] } },
  blockExplorers: { default: { name: 'Aevum Explorer', url: AEVUM_EXPLORER } },
  testnet: true,
});

/** How long a signed payment quote stays payable. */
export const QUOTE_TTL_SECONDS = 300;
/** Extra time before an unpaid order is marked expired, to cover block delay. */
export const QUOTE_EXPIRY_GRACE_SECONDS = 120;
/** Must match AevumPay.AGENT_REFUND_DELAY. */
export const PAYER_REFUND_DELAY_SECONDS = 30 * 60;

/** Allowed clock difference for signed agent requests. */
export const SIGNATURE_WINDOW_MS = 2 * 60 * 1000;

/** Global bounds on one order, in US cents, whatever the agent's caps say. */
export const MIN_ORDER_CENTS = 2;
export const MAX_ORDER_CENTS = 50_000;

/** Reads of an order move it forward at most this often. */
export const RECONCILE_THROTTLE_MS = 5_000;
/** Card creation attempts before the order is refunded. */
export const MAX_ISSUE_ATTEMPTS = 3;
/** Refused orders in a row before the service places a hold (if it holds the role). */
export const HOLD_AFTER_REFUSALS = 3;

export const HEADERS = {
  agent: 'x-aevumpay-agent',
  timestamp: 'x-aevumpay-timestamp',
  signature: 'x-aevumpay-signature',
  idempotency: 'idempotency-key',
} as const;
