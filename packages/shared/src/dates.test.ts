import { describe, expect, it } from 'vitest';
import { businessToday, financialYearOf, isValidIsoDate } from './dates.js';

describe('dates', () => {
  it('validates calendar dates', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('26-01-01')).toBe(false);
  });

  it('computes the business date in Asia/Kolkata (UTC+05:30)', () => {
    // 2026-03-31T18:29:59Z is 23:59:59 IST on 31 March
    expect(businessToday(new Date('2026-03-31T18:29:59Z'))).toBe('2026-03-31');
    // 2026-03-31T18:30:00Z is 00:00 IST on 1 April
    expect(businessToday(new Date('2026-03-31T18:30:00Z'))).toBe('2026-04-01');
  });

  it('maps dates to the April–March financial year', () => {
    expect(financialYearOf('2026-04-01')).toEqual({
      label: '2026-27',
      shortLabel: '26-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
    });
    expect(financialYearOf('2027-03-31').label).toBe('2026-27');
    expect(financialYearOf('2026-03-31').label).toBe('2025-26');
    expect(financialYearOf('2099-12-31').shortLabel).toBe('99-00');
  });
});
