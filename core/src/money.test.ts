import { describe, expect, it } from 'vitest';
import { centsToUsdcUnits, formatUsd, formatUsdcUnits, parseUsd, tryParseUsd, usdcUnitsToCents } from './money';

describe('money', () => {
  it('parses dollar strings to cents', () => {
    expect(parseUsd('12')).toBe(1200);
    expect(parseUsd('12.5')).toBe(1250);
    expect(parseUsd('12.05')).toBe(1205);
    expect(parseUsd('0.50')).toBe(50);
    expect(parseUsd(' 20 ')).toBe(2000);
  });

  it('rejects malformed amounts', () => {
    for (const bad of ['', '-1', '1.234', 'abc', '01', '1e3', '12,00', '.5', '99999999']) {
      expect(() => parseUsd(bad), bad).toThrow();
      expect(tryParseUsd(bad)).toBeNull();
    }
  });

  it('formats cents', () => {
    expect(formatUsd(1200)).toBe('12.00');
    expect(formatUsd(5)).toBe('0.05');
    expect(formatUsd(0)).toBe('0.00');
  });

  it('converts between cents and USDC base units exactly', () => {
    expect(centsToUsdcUnits(1200)).toBe(12_000_000n);
    expect(usdcUnitsToCents(12_000_000n)).toBe(1200);
    expect(() => usdcUnitsToCents(12_000_001n)).toThrow();
    expect(formatUsdcUnits(12_500_000n)).toBe('12.5');
    expect(formatUsdcUnits(12_000_000n)).toBe('12');
  });
});
