import { Decimal as DecimalJs } from 'decimal.js';
import { z } from 'zod';

/**
 * Money handling rules (see docs/ARCHITECTURE.md §4.1):
 * - Authoritative arithmetic uses Decimal only, never JS numbers.
 * - Money crosses the wire as a string with exactly two decimals, e.g. "12500.00".
 * - Rounding is half-up to 2 decimal places.
 */
const MoneyDecimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP });

export type MoneyInput = DecimalJs | string;

/** Upper bound of DECIMAL(15,2): 13 integer digits. */
export const MONEY_PATTERN = /^-?\d{1,13}\.\d{2}$/;
const MONEY_INPUT_PATTERN = /^-?\d{1,13}(\.\d{1,2})?$/;

export const moneyStringSchema = z
  .string()
  .regex(MONEY_PATTERN, { error: 'Must be an amount with two decimals, e.g. 1250.00' });

/** Lenient input (accepts "1250", "1250.5") and normalizes to "1250.50". */
export const moneyInputSchema = z
  .string()
  .trim()
  .regex(MONEY_INPUT_PATTERN, { error: 'Enter a valid amount (up to 2 decimals)' })
  .transform((v) => toMoneyString(v));

export function money(value: MoneyInput): DecimalJs {
  if (typeof value === 'string' && !MONEY_INPUT_PATTERN.test(value.trim())) {
    throw new RangeError(`Invalid money value: "${value}"`);
  }
  return new MoneyDecimal(value);
}

export function roundMoney(value: MoneyInput): DecimalJs {
  return new MoneyDecimal(value).toDecimalPlaces(2, DecimalJs.ROUND_HALF_UP);
}

export function toMoneyString(value: MoneyInput): string {
  return roundMoney(value).toFixed(2);
}

export function sumMoney(values: readonly MoneyInput[]): DecimalJs {
  return values.reduce<DecimalJs>((acc, v) => acc.plus(new MoneyDecimal(v)), new MoneyDecimal(0));
}

export function moneyEquals(a: MoneyInput, b: MoneyInput): boolean {
  return roundMoney(a).equals(roundMoney(b));
}

export function isZeroMoney(value: MoneyInput): boolean {
  return roundMoney(value).isZero();
}

/** Decimal constructor configured for money (precision 40, half-up). Also usable as a type. */
export const Decimal = MoneyDecimal;
export type Decimal = InstanceType<typeof MoneyDecimal>;
