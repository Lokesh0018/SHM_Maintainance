import {
  calculateLine,
  sumLines,
  Decimal,
  type CalcLine,
  type CalcTotals,
  type TaxType,
} from '@businessos/shared';
import { Errors } from '../../lib/errors.js';

export interface LineInput {
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxType: TaxType;
  taxRate: string;
}

export interface ComputedDocument<L extends LineInput> {
  lines: (L & CalcLine & { lineNo: number })[];
  totals: CalcTotals;
}

/** Authoritative document maths (same functions the UI uses for its preview). */
export function computeDocument<L extends LineInput>(inputs: readonly L[]): ComputedDocument<L> {
  const issues: { path: string; message: string }[] = [];
  const lines = inputs.map((l, i) => {
    try {
      return { ...l, ...calculateLine(l), lineNo: i + 1 };
    } catch (e) {
      issues.push({ path: `lines.${i}`, message: e instanceof Error ? e.message : 'Invalid line' });
      return null;
    }
  });
  if (issues.length > 0) throw Errors.validation(issues, 'Some lines are invalid.');
  const ok = lines.filter((l): l is L & CalcLine & { lineNo: number } => l !== null);
  const totals = sumLines(ok);
  if (!new Decimal(totals.total).isPositive() || new Decimal(totals.total).isZero()) {
    throw Errors.validation(
      [{ path: 'lines', message: 'The total must be more than zero.' }],
      'The total must be more than zero.',
    );
  }
  return { lines: ok, totals };
}

/** Line columns for Prisma create (amount strings accepted for Decimal columns). */
export function lineColumns(l: LineInput & CalcLine & { lineNo: number }) {
  return {
    lineNo: l.lineNo,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    gross: l.gross,
    discount: l.discount,
    taxable: l.taxable,
    taxType: l.taxType,
    taxRate: l.taxType === 'NONE' ? '0' : l.taxRate,
    cgst: l.cgst,
    sgst: l.sgst,
    igst: l.igst,
    tax: l.tax,
    total: l.total,
  };
}

export function totalColumns(t: CalcTotals) {
  return {
    subtotal: t.subtotal,
    discountTotal: t.discountTotal,
    taxableTotal: t.taxableTotal,
    cgstTotal: t.cgstTotal,
    sgstTotal: t.sgstTotal,
    igstTotal: t.igstTotal,
    taxTotal: t.taxTotal,
    total: t.total,
  };
}

interface DecLike {
  toFixed(dp: number): string;
}
export const m = (d: DecLike) => d.toFixed(2);

/** Status after a change in the paid amount. */
export function paidStatus<T extends string>(
  total: DecLike,
  paid: DecLike,
  open: T,
  partial: T,
  paidS: T,
): T {
  const t = new Decimal(total.toFixed(2));
  const p = new Decimal(paid.toFixed(2));
  if (p.isZero()) return open;
  return p.gte(t) ? paidS : partial;
}
