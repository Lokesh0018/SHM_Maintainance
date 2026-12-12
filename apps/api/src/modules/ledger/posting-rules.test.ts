import { describe, expect, it } from 'vitest';
import { AppError } from '../../lib/errors.js';
import { reversalLines, validatePostingLines, type PostingLine } from './posting-rules.js';

const A = '01900000-0000-7000-8000-000000000001';
const B = '01900000-0000-7000-8000-000000000002';
const C = '01900000-0000-7000-8000-000000000003';
const line = (accountId: string, debit: string, credit: string): PostingLine => ({
  accountId,
  debit,
  credit,
});

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.code : 'OTHER';
  }
  return 'NONE';
}

describe('validatePostingLines', () => {
  it('accepts a balanced two-line entry and normalizes amounts', () => {
    const r = validatePostingLines([line(A, '10000', '0'), line(B, '0', '10000.0')]);
    expect(r.totalDebit).toBe('10000.00');
    expect(r.lines.map((l) => [l.debit, l.credit])).toEqual([
      ['10000.00', '0.00'],
      ['0.00', '10000.00'],
    ]);
  });

  it('balances exactly with decimal arithmetic (0.10 + 0.20 = 0.30)', () => {
    const r = validatePostingLines([
      line(A, '0.10', '0'),
      line(B, '0.20', '0'),
      line(C, '0', '0.30'),
    ]);
    expect(r.totalDebit).toBe('0.30');
  });

  it('rejects unbalanced entries, reporting the difference', () => {
    try {
      validatePostingLines([line(A, '100.00', '0'), line(B, '0', '99.99')]);
      expect.fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).details).toMatchObject({ difference: '0.01' });
    }
  });

  it('rejects fewer than two lines', () => {
    expect(codeOf(() => validatePostingLines([line(A, '1', '0')]))).toBe('JOURNAL_UNBALANCED');
  });

  it('rejects a line with both or neither side', () => {
    expect(codeOf(() => validatePostingLines([line(A, '5', '5'), line(B, '0', '0')]))).toBe(
      'JOURNAL_UNBALANCED',
    );
  });

  it('rejects negative amounts and more than two decimals', () => {
    expect(codeOf(() => validatePostingLines([line(A, '-5', '0'), line(B, '0', '-5')]))).toBe(
      'JOURNAL_UNBALANCED',
    );
    expect(codeOf(() => validatePostingLines([line(A, '1.005', '0'), line(B, '0', '1.005')]))).toBe(
      'JOURNAL_UNBALANCED',
    );
  });

  it('rejects zero-value entries', () => {
    expect(codeOf(() => validatePostingLines([line(A, '0', '0'), line(B, '0', '0')]))).toBe(
      'JOURNAL_UNBALANCED',
    );
  });

  it('builds an exact mirror for reversals', () => {
    const { lines } = validatePostingLines([line(A, '250.50', '0'), line(B, '0', '250.50')]);
    const rev = reversalLines(lines);
    expect(rev.map((l) => [l.accountId, l.debit, l.credit])).toEqual([
      [A, '0.00', '250.50'],
      [B, '250.50', '0.00'],
    ]);
    expect(validatePostingLines(rev).totalDebit).toBe('250.50');
  });
});
