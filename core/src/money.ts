import { AxionError } from './errors';
import { TOKEN_DECIMALS } from './constants';

const USD_PATTERN = /^(0|[1-9]\d{0,6})(\.\d{1,2})?$/;

/** "12", "12.5" or "12.50" to integer cents. Rejects more than two decimals. */
export function parseUsd(input: string): number {
  const s = String(input).trim();
  if (!USD_PATTERN.test(s)) {
    throw new AxionError('invalid_amount', `Amount must be dollars with at most two decimals, got "${input}"`);
  }
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** Like parseUsd, but returns null for anything invalid instead of throwing. */
export function tryParseUsd(input: string | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  try {
    return parseUsd(input);
  } catch {
    return null;
  }
}

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const UNITS_PER_CENT = 10n ** BigInt(TOKEN_DECIMALS - 2);

export function centsToUsdcUnits(cents: number): bigint {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new AxionError('invalid_amount', 'Cents must be a non-negative integer');
  return BigInt(cents) * UNITS_PER_CENT;
}

export function usdcUnitsToCents(units: bigint): number {
  if (units % UNITS_PER_CENT !== 0n) throw new AxionError('invalid_amount', 'USDC amount is not a whole number of cents');
  return Number(units / UNITS_PER_CENT);
}

export function formatUsdcUnits(units: bigint): string {
  const whole = units / 10n ** BigInt(TOKEN_DECIMALS);
  const frac = (units % 10n ** BigInt(TOKEN_DECIMALS)).toString().padStart(TOKEN_DECIMALS, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}
