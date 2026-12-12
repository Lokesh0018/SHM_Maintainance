import {
  Decimal,
  toMoneyString,
  type BusinessVerticalKey,
  type SummaryFigures,
  type TaxType,
} from '@businessos/shared';
import type { Db, Tx } from '../../lib/db.js';
import { Errors } from '../../lib/errors.js';
import { m } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { createInvoiceDraft, issueInvoice } from './invoices.service.js';

/**
 * Issues a one-line invoice for an operational module (milestone, fee, installment) through the
 * standard invoice rules: Dr AR · Cr the vertical's revenue · Cr GST output. The invoice keeps a link
 * to its source so module figures are always read from real invoices.
 */
export async function issueModuleInvoice(
  tx: Tx,
  input: {
    clientId: string;
    issueDate: string;
    dueDate: string;
    vertical: BusinessVerticalKey;
    description: string;
    amount: string;
    taxType: TaxType;
    taxRate: string;
    sourceType: string;
    sourceId: string;
    notes: string | null;
  },
  actor: PostingActor,
): Promise<string> {
  if (input.dueDate < input.issueDate)
    throw Errors.validation([
      { path: 'dueDate', message: 'Due date cannot be before the issue date' },
    ]);
  const vertical = await tx.businessVertical.findUnique({ where: { key: input.vertical } });
  if (!vertical?.isActive) throw Errors.businessRule('That business line is not active.');
  const invoiceId = await createInvoiceDraft(
    tx,
    {
      clientId: input.clientId,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      notes: input.notes,
      terms: null,
      lines: [
        {
          description: input.description.slice(0, 500),
          quantity: '1',
          unitPrice: new Decimal(input.amount).toFixed(2),
          discount: '0',
          taxType: input.taxType,
          taxRate: input.taxType === 'NONE' ? '0' : input.taxRate,
          verticalId: vertical.id,
        },
      ],
    },
    actor,
  );
  await tx.invoice.update({
    where: { id: invoiceId },
    data: { sourceType: input.sourceType, sourceId: input.sourceId },
  });
  await issueInvoice(tx, invoiceId, actor);
  return invoiceId;
}

interface InvoiceLike {
  status: string;
  total: { toFixed(dp: number): string };
  taxableTotal: { toFixed(dp: number): string };
  amountPaid: { toFixed(dp: number): string };
}

const ISSUED = ['ISSUED', 'PARTIALLY_PAID', 'PAID'];

/** Invoiced (incl. GST), taxable, collected and outstanding over issued, non-void invoices. */
export function invoiceFigures(
  invoices: readonly (InvoiceLike | null | undefined)[],
): SummaryFigures & {
  taxable: string;
} {
  let total = new Decimal(0);
  let taxable = new Decimal(0);
  let paid = new Decimal(0);
  for (const inv of invoices) {
    if (!inv || !ISSUED.includes(inv.status)) continue;
    total = total.plus(m(inv.total));
    taxable = taxable.plus(m(inv.taxableTotal));
    paid = paid.plus(m(inv.amountPaid));
  }
  return {
    invoiced: toMoneyString(total),
    taxable: toMoneyString(taxable),
    collected: toMoneyString(paid),
    outstanding: toMoneyString(total.minus(paid)),
  };
}

/** Invoices raised by a module for a set of source records. */
export async function invoicesBySource(db: Db | Tx, sourceType: string, sourceIds: string[]) {
  if (sourceIds.length === 0) return [];
  return db.invoice.findMany({
    where: { sourceType, sourceId: { in: sourceIds }, status: { not: 'DRAFT' } },
    orderBy: { issueDate: 'desc' },
  });
}
