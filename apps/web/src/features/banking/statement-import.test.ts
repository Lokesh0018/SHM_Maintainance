import { describe, expect, it } from 'vitest';
import { parseAmount, parseBankDate, parseCsv } from './statement-import';

describe('bank statement CSV parsing', () => {
  it('parses quoted fields, doubled quotes and CRLF line endings', () => {
    const rows = parseCsv('Date,Narration,Amount\r\n13/12/2026,"NEFT, ""ACME""",1500.00\r\n\r\n');
    expect(rows).toEqual([
      ['Date', 'Narration', 'Amount'],
      ['13/12/2026', 'NEFT, "ACME"', '1500.00'],
    ]);
  });

  it('reads Indian bank date formats day-first', () => {
    expect(parseBankDate('2026-12-13')).toBe('2026-12-13');
    expect(parseBankDate('13/12/2026')).toBe('2026-12-13');
    expect(parseBankDate('3-4-26')).toBe('2026-04-03');
    expect(parseBankDate('13 Dec 2026')).toBe('2026-12-13');
    expect(parseBankDate('01-Apr-2027')).toBe('2027-04-01');
    expect(parseBankDate('Dec 13')).toBeNull();
  });

  it('reads amounts with grouping, brackets and Dr/Cr markers exactly', () => {
    expect(parseAmount('1,23,456.70')).toBe('123456.70');
    expect(parseAmount('₹ 500')).toBe('500.00');
    expect(parseAmount('(500.00)')).toBe('-500.00');
    expect(parseAmount('500.00 Dr')).toBe('-500.00');
    expect(parseAmount('500.00Cr')).toBe('500.00');
    expect(parseAmount('-0.10')).toBe('-0.10');
    expect(parseAmount('12.345')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
});
