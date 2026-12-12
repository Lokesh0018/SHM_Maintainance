import type {
  BillDto,
  BillSummaryDto,
  DocumentListQuery,
  PaginationMeta,
} from '@businessos/shared';
import { Decimal, toMoneyString, type billDraftSchema } from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { postEntry, reverseEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole, controlAccountIds } from '../ledger/roles.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { computeDocument, lineColumns, m, totalColumns } from '../documents/document-lines.js';
import { allocationToDto } from '../sales/invoices.service.js';

type DraftInput = z.output<typeof billDraftSchema>;

/** Bill lines debit expense accounts, or asset accounts for capitalised/prepaid purchases. */
async function assertVendorAndAccounts(tx: Tx, input: DraftInput, selfId?: string): Promise<void> {
  const vendor = await tx.vendor.findUnique({ where: { id: input.vendorId } });
  if (!vendor) throw Errors.validation([{ path: 'vendorId', message: 'Vendor not found.' }]);
  if (vendor.status !== 'ACTIVE')
    throw Errors.validation([{ path: 'vendorId', message: 'This vendor is archived.' }]);
  const dup = await tx.vendorBill.findFirst({
    where: {
      vendorId: input.vendorId,
      vendorBillNumber: input.vendorBillNumber,
      ...(selfId ? { NOT: { id: selfId } } : {}),
    },
    select: { id: true },
  });
  if (dup)
    throw Errors.validation([
      {
        path: 'vendorBillNumber',
        message: 'This vendor bill number is already recorded for this vendor.',
      },
    ]);

  const ids = [...new Set(input.lines.map((l) => l.accountId))];
  const accounts = await tx.account.findMany({ where: { id: { in: ids } } });
  const controls = await controlAccountIds(tx);
  const problems: { path: string; message: string }[] = [];
  input.lines.forEach((l, i) => {
    const a = accounts.find((x) => x.id === l.accountId);
    if (!a) problems.push({ path: `lines.${i}.accountId`, message: 'Account not found.' });
    else if (a.isGroup || !a.isActive)
      problems.push({
        path: `lines.${i}.accountId`,
        message: `${a.code} ${a.name} cannot be posted to.`,
      });
    else if (
      !(a.accountType === 'EXPENSE' || a.accountType === 'ASSET') ||
      a.isCashAccount ||
      controls.has(a.id)
    ) {
      problems.push({
        path: `lines.${i}.accountId`,
        message:
          'Choose an expense account, or an asset account for capitalised or prepaid purchases.',
      });
    }
  });
  if (problems.length > 0)
    throw Errors.validation(problems, 'Some lines use accounts that bills cannot debit.');
}

async function lockBill(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM vendor_bills WHERE id = ${id} FOR UPDATE`;
  const bill = await tx.vendorBill.findUnique({
    where: { id },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!bill) throw Errors.notFound('Vendor bill');
  return bill;
}

function draftData(input: DraftInput) {
  return {
    vendorId: input.vendorId,
    vendorBillNumber: input.vendorBillNumber,
    billDate: dateFromIso(input.billDate),
    dueDate: dateFromIso(input.dueDate),
    notes: input.notes,
  };
}

export async function createBillDraft(
  tx: Tx,
  input: DraftInput,
  actor: PostingActor,
): Promise<string> {
  await assertVendorAndAccounts(tx, input);
  const { lines, totals } = computeDocument(input.lines);
  const bill = await tx.vendorBill.create({
    data: {
      ...draftData(input),
      createdById: actor.userId,
      ...totalColumns(totals),
      lines: { create: lines.map((l) => ({ ...lineColumns(l), accountId: l.accountId })) },
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'bill.draft_created',
      entityType: 'vendor_bill',
      entityId: bill.id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return bill.id;
}

export async function updateBillDraft(
  tx: Tx,
  id: string,
  input: DraftInput,
  actor: PostingActor,
): Promise<void> {
  const bill = await lockBill(tx, id);
  if (bill.status !== 'DRAFT')
    throw new AppError(
      409,
      'LEDGER_IMMUTABLE',
      'Recorded bills cannot be edited. Cancel and record again instead.',
    );
  await assertVendorAndAccounts(tx, input, id);
  const { lines, totals } = computeDocument(input.lines);
  await tx.vendorBillLine.deleteMany({ where: { billId: id } });
  await tx.vendorBill.update({
    where: { id },
    data: {
      ...draftData(input),
      ...totalColumns(totals),
      lines: { create: lines.map((l) => ({ ...lineColumns(l), accountId: l.accountId })) },
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'bill.draft_updated',
      entityType: 'vendor_bill',
      entityId: id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
}

export async function deleteBillDraft(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const bill = await lockBill(tx, id);
  if (bill.status !== 'DRAFT')
    throw new AppError(409, 'LEDGER_IMMUTABLE', 'Only draft bills can be deleted.');
  await tx.vendorBill.delete({ where: { id } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'bill.draft_deleted',
      entityType: 'vendor_bill',
      entityId: id,
    },
    actor.meta,
  );
}

/**
 * Records a bill (ACCOUNTING_RULES.md §4.3): Dr each line's expense/asset account (taxable) ·
 * Dr GST input credit (tax components) · Cr Accounts Payable (total).
 */
export async function postBill(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const bill = await lockBill(tx, id);
  if (bill.status !== 'DRAFT')
    throw new AppError(409, 'CONFLICT', 'This bill has already been recorded.');
  const vendor = await tx.vendor.findUniqueOrThrow({ where: { id: bill.vendorId } });
  if (vendor.status !== 'ACTIVE')
    throw Errors.businessRule('The vendor is archived. Restore the vendor to record bills.');
  const billDate = isoFromDate(bill.billDate);

  const byAccount = new Map<string, Decimal>();
  for (const l of bill.lines)
    byAccount.set(l.accountId, (byAccount.get(l.accountId) ?? new Decimal(0)).plus(m(l.taxable)));
  const lines: { accountId: string; debit: string; credit: string; description?: string | null }[] =
    [];
  for (const [accountId, amount] of byAccount)
    if (!amount.isZero()) lines.push({ accountId, debit: toMoneyString(amount), credit: '0' });
  const taxes: ['GST_INPUT_CGST' | 'GST_INPUT_SGST' | 'GST_INPUT_IGST', string][] = [
    ['GST_INPUT_CGST', m(bill.cgstTotal)],
    ['GST_INPUT_SGST', m(bill.sgstTotal)],
    ['GST_INPUT_IGST', m(bill.igstTotal)],
  ];
  for (const [role, amount] of taxes)
    if (amount !== '0.00')
      lines.push({ accountId: await accountForRole(tx, role), debit: amount, credit: '0' });
  lines.push({
    accountId: await accountForRole(tx, 'ACCOUNTS_PAYABLE'),
    debit: '0',
    credit: m(bill.total),
    description: vendor.name,
  });

  const billNumber = await nextFormattedNumber(tx, 'VENDOR_BILL', 'BILL', billDate);
  const entry = await postEntry(
    tx,
    {
      entryDate: billDate,
      description: `Bill ${bill.vendorBillNumber} · ${vendor.name} (${billNumber})`,
      sourceType: 'VENDOR_BILL',
      sourceId: bill.id,
      postingEvent: 'BILL_RECORDED',
      lines,
    },
    actor,
  );
  await tx.vendorBill.update({
    where: { id },
    data: { status: 'OPEN', billNumber, journalEntryId: entry.id, postedAt: new Date() },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'bill.recorded',
      entityType: 'vendor_bill',
      entityId: id,
      metadata: { billNumber, entryNumber: entry.entryNumber, total: m(bill.total) },
    },
    actor.meta,
  );
}

export async function voidBill(
  tx: Tx,
  id: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<void> {
  const bill = await lockBill(tx, id);
  if (bill.status === 'DRAFT') throw Errors.businessRule('Draft bills are deleted, not cancelled.');
  if (bill.status === 'VOID')
    throw new AppError(409, 'CONFLICT', 'This bill is already cancelled.');
  if (!new Decimal(m(bill.amountPaid)).isZero())
    throw Errors.businessRule('This bill has payments applied. Void those payments first.');
  if (!bill.journalEntryId) throw Errors.businessRule('The bill has no ledger posting.');
  const reversal = await reverseEntry(
    tx,
    bill.journalEntryId,
    {
      reversalDate: input.date,
      reason: `Bill ${bill.billNumber ?? ''} cancelled: ${input.reason}`,
    },
    actor,
  );
  await tx.vendorBill.update({
    where: { id },
    data: { status: 'VOID', voidJournalEntryId: reversal.id, voidedAt: new Date() },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'bill.cancelled',
      entityType: 'vendor_bill',
      entityId: id,
      metadata: { reason: input.reason, reversal: reversal.entryNumber },
    },
    actor.meta,
  );
}

// ── Queries ─────────────────────────────────────────────────────────────

const summaryInclude = { vendor: { select: { id: true, name: true } } } as const;
type BillWithVendor = Prisma.VendorBillGetPayload<{ include: typeof summaryInclude }>;

function summary(b: BillWithVendor): BillSummaryDto {
  return {
    id: b.id,
    billNumber: b.billNumber,
    vendorBillNumber: b.vendorBillNumber,
    status: b.status,
    billDate: isoFromDate(b.billDate),
    dueDate: isoFromDate(b.dueDate),
    vendor: b.vendor,
    subtotal: m(b.subtotal),
    discountTotal: m(b.discountTotal),
    taxableTotal: m(b.taxableTotal),
    cgstTotal: m(b.cgstTotal),
    sgstTotal: m(b.sgstTotal),
    igstTotal: m(b.igstTotal),
    taxTotal: m(b.taxTotal),
    total: m(b.total),
    amountPaid: m(b.amountPaid),
    outstanding:
      b.status === 'VOID' || b.status === 'DRAFT'
        ? '0.00'
        : toMoneyString(new Decimal(m(b.total)).minus(m(b.amountPaid))),
    notes: b.notes,
    journalEntryId: b.journalEntryId,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

export async function listBills(
  db: Db,
  q: DocumentListQuery,
): Promise<{ data: BillSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.VendorBillWhereInput = {
    ...(q.status ? { status: q.status as BillWithVendor['status'] } : {}),
    ...(q.open === 'true' ? { status: { in: ['OPEN', 'PARTIALLY_PAID'] } } : {}),
    ...(q.partyId ? { vendorId: q.partyId } : {}),
    ...(q.from || q.to
      ? {
          billDate: {
            ...(q.from ? { gte: dateFromIso(q.from) } : {}),
            ...(q.to ? { lte: dateFromIso(q.to) } : {}),
          },
        }
      : {}),
    ...(q.q
      ? {
          OR: [
            { billNumber: { contains: q.q } },
            { vendorBillNumber: { contains: q.q } },
            { vendor: { name: { contains: q.q } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.vendorBill.count({ where }),
    db.vendorBill.findMany({
      where,
      include: summaryInclude,
      orderBy: [{ billDate: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(summary), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function getBill(db: Db, id: string): Promise<BillDto> {
  const b = await db.vendorBill.findUnique({
    where: { id },
    include: {
      ...summaryInclude,
      lines: {
        orderBy: { lineNo: 'asc' },
        include: { account: { select: { code: true, name: true } } },
      },
      allocations: {
        orderBy: { createdAt: 'asc' },
        include: {
          payment: { select: { paymentNumber: true } },
          vendorBill: { select: { id: true, billNumber: true } },
        },
      },
    },
  });
  if (!b) throw Errors.notFound('Vendor bill');
  return {
    ...summary(b),
    lines: b.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      description: l.description,
      accountId: l.accountId,
      accountCode: l.account.code,
      accountName: l.account.name,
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
    allocations: b.allocations.map(allocationToDto),
  };
}
