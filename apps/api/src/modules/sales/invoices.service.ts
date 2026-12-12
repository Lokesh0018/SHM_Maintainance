import type {
  AllocationDto,
  InvoiceDraftInput,
  InvoiceDto,
  InvoiceSummaryDto,
  DocumentListQuery,
  PaginationMeta,
} from '@businessos/shared';
import { Decimal, toMoneyString } from '@businessos/shared';
import type { z } from 'zod';
import type { invoiceDraftSchema } from '@businessos/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { postEntry, reverseEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { computeDocument, lineColumns, m, totalColumns } from '../documents/document-lines.js';

type DraftInput = z.output<typeof invoiceDraftSchema>;

async function assertClientAndVerticals(tx: Tx, input: DraftInput): Promise<void> {
  const client = await tx.client.findUnique({ where: { id: input.clientId } });
  if (!client) throw Errors.validation([{ path: 'clientId', message: 'Client not found.' }]);
  if (client.status !== 'ACTIVE')
    throw Errors.validation([{ path: 'clientId', message: 'This client is archived.' }]);
  const ids = [...new Set(input.lines.map((l) => l.verticalId))];
  const found = await tx.businessVertical.count({ where: { id: { in: ids }, isActive: true } });
  if (found !== ids.length)
    throw Errors.validation([{ path: 'lines', message: 'Unknown or inactive business line.' }]);
}

async function lockInvoice(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR UPDATE`;
  const inv = await tx.invoice.findUnique({
    where: { id },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!inv) throw Errors.notFound('Invoice');
  return inv;
}

export async function createInvoiceDraft(
  tx: Tx,
  input: DraftInput,
  actor: PostingActor,
): Promise<string> {
  await assertClientAndVerticals(tx, input);
  const { lines, totals } = computeDocument(input.lines);
  const inv = await tx.invoice.create({
    data: {
      clientId: input.clientId,
      issueDate: dateFromIso(input.issueDate),
      dueDate: dateFromIso(input.dueDate),
      notes: input.notes,
      terms: input.terms,
      createdById: actor.userId,
      ...totalColumns(totals),
      lines: { create: lines.map((l) => ({ ...lineColumns(l), verticalId: l.verticalId })) },
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'invoice.draft_created',
      entityType: 'invoice',
      entityId: inv.id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return inv.id;
}

export async function updateInvoiceDraft(
  tx: Tx,
  id: string,
  input: DraftInput,
  actor: PostingActor,
): Promise<void> {
  const inv = await lockInvoice(tx, id);
  if (inv.status !== 'DRAFT')
    throw new AppError(
      409,
      'LEDGER_IMMUTABLE',
      'Issued invoices cannot be edited. Cancel and re-issue instead.',
    );
  await assertClientAndVerticals(tx, input);
  const { lines, totals } = computeDocument(input.lines);
  await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
  await tx.invoice.update({
    where: { id },
    data: {
      clientId: input.clientId,
      issueDate: dateFromIso(input.issueDate),
      dueDate: dateFromIso(input.dueDate),
      notes: input.notes,
      terms: input.terms,
      ...totalColumns(totals),
      lines: { create: lines.map((l) => ({ ...lineColumns(l), verticalId: l.verticalId })) },
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'invoice.draft_updated',
      entityType: 'invoice',
      entityId: id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
}

export async function deleteInvoiceDraft(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const inv = await lockInvoice(tx, id);
  if (inv.status !== 'DRAFT')
    throw new AppError(409, 'LEDGER_IMMUTABLE', 'Only draft invoices can be deleted.');
  await tx.invoice.delete({ where: { id } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'invoice.draft_deleted',
      entityType: 'invoice',
      entityId: id,
    },
    actor.meta,
  );
}

/**
 * Issues an invoice (ACCOUNTING_RULES.md §4.1): Dr Accounts Receivable (total) · Cr revenue of each
 * line's business vertical (taxable amount) · Cr GST output (tax components).
 */
export async function issueInvoice(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const inv = await lockInvoice(tx, id);
  if (inv.status !== 'DRAFT')
    throw new AppError(409, 'CONFLICT', 'This invoice has already been issued.');
  const client = await tx.client.findUniqueOrThrow({ where: { id: inv.clientId } });
  if (client.status !== 'ACTIVE')
    throw Errors.businessRule('The client is archived. Restore the client to issue invoices.');

  const issueDate = isoFromDate(inv.issueDate);
  const verticals = await tx.businessVertical.findMany({
    where: { id: { in: inv.lines.map((l) => l.verticalId) } },
  });
  const revenueByVertical = new Map<string, Decimal>();
  for (const l of inv.lines)
    revenueByVertical.set(
      l.verticalId,
      (revenueByVertical.get(l.verticalId) ?? new Decimal(0)).plus(m(l.taxable)),
    );

  const lines: {
    accountId: string;
    debit: string;
    credit: string;
    verticalId?: string | null;
    description?: string | null;
  }[] = [
    {
      accountId: await accountForRole(tx, 'ACCOUNTS_RECEIVABLE'),
      debit: m(inv.total),
      credit: '0',
      description: client.name,
    },
  ];
  for (const [verticalId, amount] of revenueByVertical) {
    const v = verticals.find((x) => x.id === verticalId);
    if (!v) throw Errors.businessRule('Business line not found.');
    if (!amount.isZero())
      lines.push({
        accountId: v.revenueAccountId,
        debit: '0',
        credit: toMoneyString(amount),
        verticalId,
      });
  }
  const taxes: ['GST_OUTPUT_CGST' | 'GST_OUTPUT_SGST' | 'GST_OUTPUT_IGST', string][] = [
    ['GST_OUTPUT_CGST', m(inv.cgstTotal)],
    ['GST_OUTPUT_SGST', m(inv.sgstTotal)],
    ['GST_OUTPUT_IGST', m(inv.igstTotal)],
  ];
  for (const [role, amount] of taxes) {
    if (amount !== '0.00')
      lines.push({ accountId: await accountForRole(tx, role), debit: '0', credit: amount });
  }

  const invoiceNumber = await nextFormattedNumber(tx, 'INVOICE', 'INV', issueDate);
  const entry = await postEntry(
    tx,
    {
      entryDate: issueDate,
      description: `Invoice ${invoiceNumber} · ${client.name}`,
      sourceType: 'INVOICE',
      sourceId: inv.id,
      postingEvent: 'INVOICE_ISSUED',
      lines,
    },
    actor,
  );
  await tx.invoice.update({
    where: { id },
    data: { status: 'ISSUED', invoiceNumber, journalEntryId: entry.id, issuedAt: new Date() },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'invoice.issued',
      entityType: 'invoice',
      entityId: id,
      metadata: { invoiceNumber, entryNumber: entry.entryNumber, total: m(inv.total) },
    },
    actor.meta,
  );
}

/** Cancels an issued, unpaid invoice with an exact reversal of its posting. */
export async function voidInvoice(
  tx: Tx,
  id: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<void> {
  const inv = await lockInvoice(tx, id);
  if (inv.status === 'DRAFT')
    throw Errors.businessRule('Draft invoices are deleted, not cancelled.');
  if (inv.status === 'VOID')
    throw new AppError(409, 'CONFLICT', 'This invoice is already cancelled.');
  if (!new Decimal(m(inv.amountPaid)).isZero()) {
    throw Errors.businessRule(
      'This invoice has payments applied. Void those payments first, then cancel the invoice.',
    );
  }
  if (!inv.journalEntryId) throw Errors.businessRule('The invoice has no ledger posting.');
  const reversal = await reverseEntry(
    tx,
    inv.journalEntryId,
    {
      reversalDate: input.date,
      reason: `Invoice ${inv.invoiceNumber ?? ''} cancelled: ${input.reason}`,
    },
    actor,
  );
  await tx.invoice.update({
    where: { id },
    data: { status: 'VOID', voidJournalEntryId: reversal.id, voidedAt: new Date() },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'invoice.cancelled',
      entityType: 'invoice',
      entityId: id,
      metadata: { reason: input.reason, reversal: reversal.entryNumber },
    },
    actor.meta,
  );
}

// ── Queries ─────────────────────────────────────────────────────────────

const summaryInclude = { client: { select: { id: true, name: true } } } as const;
type InvoiceWithClient = Prisma.InvoiceGetPayload<{ include: typeof summaryInclude }>;

function summary(i: InvoiceWithClient): InvoiceSummaryDto {
  return {
    id: i.id,
    invoiceNumber: i.invoiceNumber,
    status: i.status,
    issueDate: isoFromDate(i.issueDate),
    dueDate: isoFromDate(i.dueDate),
    client: i.client,
    subtotal: m(i.subtotal),
    discountTotal: m(i.discountTotal),
    taxableTotal: m(i.taxableTotal),
    cgstTotal: m(i.cgstTotal),
    sgstTotal: m(i.sgstTotal),
    igstTotal: m(i.igstTotal),
    taxTotal: m(i.taxTotal),
    total: m(i.total),
    amountPaid: m(i.amountPaid),
    outstanding:
      i.status === 'VOID' || i.status === 'DRAFT'
        ? '0.00'
        : toMoneyString(new Decimal(m(i.total)).minus(m(i.amountPaid))),
    notes: i.notes,
    journalEntryId: i.journalEntryId,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

export async function listInvoices(
  db: Db,
  q: DocumentListQuery,
): Promise<{ data: InvoiceSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.InvoiceWhereInput = {
    ...(q.status ? { status: q.status as InvoiceWithClient['status'] } : {}),
    ...(q.open === 'true' ? { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } } : {}),
    ...(q.partyId ? { clientId: q.partyId } : {}),
    ...(q.from || q.to
      ? {
          issueDate: {
            ...(q.from ? { gte: dateFromIso(q.from) } : {}),
            ...(q.to ? { lte: dateFromIso(q.to) } : {}),
          },
        }
      : {}),
    ...(q.q
      ? { OR: [{ invoiceNumber: { contains: q.q } }, { client: { name: { contains: q.q } } }] }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.invoice.count({ where }),
    db.invoice.findMany({
      where,
      include: summaryInclude,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(summary), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export function allocationToDto(a: {
  id: string;
  paymentId: string;
  amount: { toFixed(dp: number): string };
  allocationDate: Date;
  voidedAt: Date | null;
  payment: { paymentNumber: string };
  invoice?: { id: string; invoiceNumber: string | null } | null;
  vendorBill?: { id: string; billNumber: string | null } | null;
}): AllocationDto {
  return {
    id: a.id,
    paymentId: a.paymentId,
    paymentNumber: a.payment.paymentNumber,
    documentId: a.invoice?.id ?? a.vendorBill?.id ?? '',
    documentNumber: a.invoice?.invoiceNumber ?? a.vendorBill?.billNumber ?? null,
    allocationDate: isoFromDate(a.allocationDate),
    amount: m(a.amount),
    voided: a.voidedAt !== null,
  };
}

export async function getInvoice(db: Db, id: string): Promise<InvoiceDto> {
  const i = await db.invoice.findUnique({
    where: { id },
    include: {
      ...summaryInclude,
      lines: { orderBy: { lineNo: 'asc' }, include: { vertical: { select: { name: true } } } },
      allocations: {
        orderBy: { createdAt: 'asc' },
        include: {
          payment: { select: { paymentNumber: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
        },
      },
    },
  });
  if (!i) throw Errors.notFound('Invoice');
  return {
    ...summary(i),
    terms: i.terms,
    lines: i.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      description: l.description,
      verticalId: l.verticalId,
      verticalName: l.vertical.name,
      quantity: l.quantity.toFixed(3).replace(/\.?0+$/, ''),
      unitPrice: m(l.unitPrice),
      gross: m(l.gross),
      discount: m(l.discount),
      taxable: m(l.taxable),
      taxType: l.taxType,
      taxRate: l.taxRate.toFixed(4).replace(/\.?0+$/, ''),
      cgst: m(l.cgst),
      sgst: m(l.sgst),
      igst: m(l.igst),
      tax: m(l.tax),
      total: m(l.total),
    })),
    allocations: i.allocations.map(allocationToDto),
  };
}

export type { InvoiceDraftInput };
