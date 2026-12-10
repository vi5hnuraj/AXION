import type { Config } from '../config';
import { MockVoucherProvider } from './mock';
import { TokenVoucherProvider } from './token';
import type { VoucherProvider } from './types';

/** `mock` issues a fake code; `token` issues a signed access token for the paid endpoint. */
export function createVoucherProvider(cfg: Config): VoucherProvider {
  if (cfg.VOUCHER_PROVIDER === 'token') {
    if (!cfg.VOUCHER_TOKEN_SECRET) throw new Error('VOUCHER_PROVIDER=token needs VOUCHER_TOKEN_SECRET (16+ characters)');
    return new TokenVoucherProvider(cfg.VOUCHER_TOKEN_SECRET, cfg.PUBLIC_BASE_URL ?? 'http://127.0.0.1:3100');
  }
  return new MockVoucherProvider();
}

export { MockVoucherProvider } from './mock';
export { TokenVoucherProvider, signAccessToken, verifyAccessToken } from './token';
export type { CreateVoucherInput, VoucherProvider, VoucherReward } from './types';
