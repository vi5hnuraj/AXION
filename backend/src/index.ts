import { getContext } from './context';
import { createRouter } from './router';

export { buildContext, getContext, type AppContext, type ContextOverrides } from './context';
export { loadConfig, type Config } from './config';
export { openDb, ensureSchema, withLease, type Db, type DbRow, type DbStatement } from './db';
export { ViemEnsReader, normalizeName, type AgentSnapshot, type EnsReader } from './ens';
export { ViemChain, type Chain, type EscrowOrder, type TxStatus } from './chain';
export { OrderService, type OrderRow, type HoldWriter } from './orders';
export { TestIssuer } from './issuer/test-issuer';
export {
  createVoucherProvider,
  MockVoucherProvider,
  TokenVoucherProvider,
  signAccessToken,
  verifyAccessToken,
} from './vouchers';
export type { AccessTokenPayload } from './vouchers/token';
export { paidAccess } from './paid';
export type { PaidAccessView } from './paid';
export type { VoucherProvider, VoucherReward, CreateVoucherInput } from './vouchers';
export { WebhookDispatcher, safeWebhookUrl, signWebhook, type WebhookPayload } from './webhooks';
export { UniswapClient } from './uniswap';
export { EnsHoldWriter, dnsEncode, ENSV2_SET_TEXT_ABI, ensTextWriteData, selectEnsWriteData } from './hold';
export { shopCheckout, shopReceipts, type ShopReceipt } from './shop';
export { signUp, logIn, logOut, getSessionUser, hashPassword, verifyPassword, SESSION_TTL_MS, type Session } from './accounts';
export {
  createAgent,
  listAgents,
  getAgent,
  renewClaim,
  deleteAgent,
  claimAgent,
  claimMessage,
  walletBalances,
  CLAIM_TTL_MS,
  type OwnedAgent,
  type CreatedAgent,
  type ClaimResult,
  type WalletBalances,
} from './agents';
export type { Issuer, IssuedCard, ChargeInput, ChargeResult } from './issuer/types';
export { createRouter } from './router';
export { json, errorResponse, parseJson } from './http';

/** The /v1 API handler, built from environment variables on first use. */
export const handleV1 = createRouter(getContext);
