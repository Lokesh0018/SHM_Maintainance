import { Decimal, money, toMoneyString } from '@businessos/shared';
import { AppError } from '../../lib/errors.js';

/** A journal line as submitted to the posting engine. Amounts are decimal strings. */
export interface PostingLine {
  accountId: string;
  debit: string;
  credit: string;
  description?: string | null;
  verticalId?: string | null;
}

export interface NormalizedLine {
  accountId: string;
  debit: string;
  credit: string;
  description: string | null;
  verticalId: string | null;
}

export interface ValidatedLines {
  lines: NormalizedLine[];
  totalDebit: string;
}

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? null : trimmed;
}

const MAX_LINE_AMOUNT = new Decimal('9999999999999.99');

/**
 * Pure double-entry validation (ACCOUNTING_RULES.md §5, I1–I3):
 * - at least two lines;
 * - each amount ≥ 0 with at most 2 decimals, and exactly one side positive per line;
 * - Σ debit = Σ credit exactly (decimal arithmetic) and non-zero.
 */
export function validatePostingLines(input: readonly PostingLine[]): ValidatedLines {
  if (input.length < 2) {
    throw new AppError(422, 'JOURNAL_UNBALANCED', 'A journal entry needs at least two lines.');
  }
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  const issues: { path: string; message: string }[] = [];

  const lines = input.map((line, i) => {
    let debit: Decimal;
    let credit: Decimal;
    try {
      debit = money(line.debit);
      credit = money(line.credit);
    } catch {
      issues.push({
        path: `lines.${i}`,
        message: 'Amounts must be numbers with at most 2 decimals.',
      });
      return null;
    }
    if (debit.isNegative() || credit.isNegative()) {
      issues.push({ path: `lines.${i}`, message: 'Amounts cannot be negative.' });
    } else if (debit.decimalPlaces() > 2 || credit.decimalPlaces() > 2) {
      issues.push({ path: `lines.${i}`, message: 'Amounts can have at most 2 decimals.' });
    } else if (debit.gt(MAX_LINE_AMOUNT) || credit.gt(MAX_LINE_AMOUNT)) {
      issues.push({ path: `lines.${i}`, message: 'Amount is too large.' });
    } else if (debit.isZero() === credit.isZero()) {
      issues.push({
        path: `lines.${i}`,
        message: 'Enter either a debit or a credit, not both or neither.',
      });
    }
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    return {
      accountId: line.accountId,
      debit: toMoneyString(debit),
      credit: toMoneyString(credit),
      description: emptyToNull(line.description),
      verticalId: line.verticalId ?? null,
    };
  });

  if (issues.length > 0) {
    throw new AppError(422, 'JOURNAL_UNBALANCED', 'Some journal lines are invalid.', issues);
  }
  if (!totalDebit.equals(totalCredit)) {
    throw new AppError(422, 'JOURNAL_UNBALANCED', 'Debits and credits must be equal.', {
      totalDebit: toMoneyString(totalDebit),
      totalCredit: toMoneyString(totalCredit),
      difference: toMoneyString(totalDebit.minus(totalCredit).abs()),
    });
  }
  if (totalDebit.isZero()) {
    throw new AppError(422, 'JOURNAL_UNBALANCED', 'A journal entry cannot be for zero.');
  }
  return {
    lines: lines.filter((l): l is NormalizedLine => l !== null),
    totalDebit: toMoneyString(totalDebit),
  };
}

/** Lines of the exact reversal: same accounts and dimensions, debit and credit swapped (I5). */
export function reversalLines(lines: readonly NormalizedLine[]): NormalizedLine[] {
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}
