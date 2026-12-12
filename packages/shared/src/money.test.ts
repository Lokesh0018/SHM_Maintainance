import { describe, expect, it } from 'vitest';
import {
  moneyEquals,
  moneyInputSchema,
  moneyStringSchema,
  roundMoney,
  sumMoney,
  toMoneyString,
} from './money.js';

describe('money', () => {
  it('avoids binary floating point errors', () => {
    expect(toMoneyString(sumMoney(['0.10', '0.20']))).toBe('0.30');
    expect(0.1 + 0.2).not.toBe(0.3); // the problem we are avoiding
  });

  it('rounds half-up to two decimals', () => {
    expect(toMoneyString('2.345')).toBe('2.35');
    expect(toMoneyString('2.344')).toBe('2.34');
    expect(toMoneyString('-2.345')).toBe('-2.35');
    expect(roundMoney('1.005').toFixed(2)).toBe('1.01');
  });

  it('sums many lines exactly', () => {
    const lines = Array.from({ length: 1000 }, () => '0.01');
    expect(toMoneyString(sumMoney(lines))).toBe('10.00');
  });

  it('handles the DECIMAL(15,2) upper range without precision loss', () => {
    expect(toMoneyString(sumMoney(['9999999999999.99', '0.00']))).toBe('9999999999999.99');
  });

  it('compares amounts by value', () => {
    expect(moneyEquals('10', '10.00')).toBe(true);
    expect(moneyEquals('10.01', '10.00')).toBe(false);
  });

  it('validates wire format strictly', () => {
    expect(moneyStringSchema.safeParse('1250.00').success).toBe(true);
    expect(moneyStringSchema.safeParse('1250').success).toBe(false);
    expect(moneyStringSchema.safeParse('1,250.00').success).toBe(false);
    expect(moneyStringSchema.safeParse('12345678901234.00').success).toBe(false);
  });

  it('normalizes lenient input', () => {
    expect(moneyInputSchema.parse('1250')).toBe('1250.00');
    expect(moneyInputSchema.parse(' 99.5 ')).toBe('99.50');
    expect(moneyInputSchema.safeParse('1.234').success).toBe(false);
    expect(moneyInputSchema.safeParse('abc').success).toBe(false);
  });
});
