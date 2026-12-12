import { describe, expect, it } from 'vitest';
import { addMonths, cycleCount, cyclePeriod, cycleTotal, fromPaise, toPaise } from './amc.js';

describe('AMC billing cycles', () => {
  it('adds months and clamps to the month end', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-12-01', 12)).toBe('2027-12-01');
  });

  it('computes the period covered by a cycle', () => {
    expect(cyclePeriod('2027-01-01', 'MONTHLY')).toEqual({
      start: '2027-01-01',
      end: '2027-01-31',
    });
    expect(cyclePeriod('2027-01-01', 'QUARTERLY')).toEqual({
      start: '2027-01-01',
      end: '2027-03-31',
    });
    expect(cyclePeriod('2026-04-01', 'ANNUAL')).toEqual({ start: '2026-04-01', end: '2027-03-31' });
  });

  it('counts cycles that start on or before the end date', () => {
    expect(cycleCount('2027-01-01', '2027-12-31', 'MONTHLY')).toBe(12);
    expect(cycleCount('2027-01-01', '2027-12-31', 'QUARTERLY')).toBe(4);
    expect(cycleCount('2027-01-01', '2027-01-01', 'ANNUAL')).toBe(1);
    expect(cycleCount('2027-01-01', '2029-01-01', 'ANNUAL')).toBe(3);
    expect(cycleCount('2027-01-01', null, 'MONTHLY')).toBe(120);
    expect(cycleCount('2027-01-01', null, 'ANNUAL')).toBe(10);
  });

  it('adds GST to the cycle price with the shared line rules', () => {
    expect(cycleTotal('10000.00', 'CGST_SGST', '18')).toBe('11800.00');
    expect(cycleTotal('999.99', 'NONE', '18')).toBe('999.99');
    expect(cycleTotal('1000', 'IGST', '18')).toBe('1180.00');
  });

  it('converts between rupees and paise exactly', () => {
    expect(toPaise('11800.00')).toBe(1_180_000);
    expect(toPaise('0.29')).toBe(29);
    expect(fromPaise(1_180_000)).toBe('11800.00');
    expect(fromPaise(29)).toBe('0.29');
    expect(() => toPaise('1.005')).toThrow(RangeError);
    expect(() => fromPaise(1.5)).toThrow(RangeError);
  });
});
