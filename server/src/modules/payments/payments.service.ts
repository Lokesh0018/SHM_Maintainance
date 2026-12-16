import type {
  PaginationMeta,
  PaymentDto,
  PaymentListQuery,
  PaymentSummaryDto,
  paymentInputSchema,
} from '@businessos/shared';
import { Decimal, toMoneyString } from '@businessos/shared';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { m, paidStatus } from '../documents/document-lines.js';
import { postEntry, reverseEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { allocationToDto } from '../sales/invoices.service.js';

type PaymentInput = z.output<typeof paymentInputSchema>;
type Direction = PaymentInput['direction'];
interface AllocationRequest {
  documentId: string;
  amount: string;
}

interface LockedDoc {
  id: string;
  number: string | null;
  partyId: string;
  date: string;
  total: Decimal;
  paid: Decimal;
  status: string;
}

const OPEN_INVOICE = ['ISSUED', 'PARTIALLY_PAID'];
const OPEN_BILL = ['OPEN', 'PARTIALLY_PAID'];

/** Locks target documents in a stable order (prevents deadlocks between concurrent payments). */
async function lockDocuments(
  tx: Tx,
  direction: Direction,
  ids: string[],
): Promise<Map<string, LockedDoc>> {
  const sorted = [...new Set(ids)].sort();
  const out = new Map<string, LockedDoc>();
  for (const id of sorted) {
    if (direction === 'RECEIPT') {
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR UPDATE`;
      const inv = await tx.invoice.findUnique({ where: { id } });
      if (inv)
        out.set(id, {
          id,
          number: inv.invoiceNumber,
          partyId: inv.clientId,
          date: isoFromDate(inv.issueDate),
          total: new Decimal(m(inv.total)),
          paid: new Decimal(m(inv.amountPaid)),
          status: inv.status,
        });
    } else {
      await tx.$queryRaw`SELECT id FROM vendor_bills WHERE id = ${id} FOR UPDATE`;
      const bill = await tx.vendorBill.findUnique({ where: { id } });
      if (bill)
        out.set(id, {
          id,
          number: bill.billNumber,
          partyId: bill.vendorId,
          date: isoFromDate(bill.billDate),
          total: new Decimal(m(bill.total)),
          paid: new Decimal(m(bill.amountPaid)),
          status: bill.status,
        });
    }
  }
  return out;
}

/**
 * I10: each allocation targets an open document of the same party, dated on or before the
 * allocation, for no more than its outstanding amount; the total cannot exceed `available`.
 */
function validateAllocations(
  direction: Direction,
  partyId: string,
  allocationDate: string,
  requests: AllocationRequest[],
  docs: Map<string, LockedDoc>,
  available: Decimal,
): Decimal {
  const issues: { path: string; message: string }[] = [];
  const seen = new Set<string>();
  let sum = new Decimal(0);
  requests.forEach((r, i) => {
    const path = `allocations.${i}`;
    const doc = docs.get(r.documentId);
    const amount = new Decimal(r.amount);
    sum = sum.plus(amount);
    if (seen.has(r.documentId)) issues.push({ path, message: 'The same document appears twice.' });
    seen.add(r.documentId);
    if (!doc) return issues.push({ path, message: 'Document not found.' });
    const label = doc.number ?? 'document';
    if (doc.partyId !== partyId)
      issues.push({
        path,
        message: `${label} belongs to a different ${direction === 'RECEIPT' ? 'client' : 'vendor'}.`,
      });
    else if (!(direction === 'RECEIPT' ? OPEN_INVOICE : OPEN_BILL).includes(doc.status))
      issues.push({ path, message: `${label} is not open for payment.` });
    else if (doc.date > allocationDate)
      issues.push({ path, message: `${label} is dated after ${allocationDate}.` });
    else if (amount.gt(doc.total.minus(doc.paid))) {
      issues.push({
        path,
        message: `More than the ${toMoneyString(doc.total.minus(doc.paid))} outstanding on ${label}.`,
      });
    }
    return undefined;
  });
  if (sum.gt(available))
    issues.push({
      path: 'allocations',
      message: `Allocations (${toMoneyString(sum)}) exceed the available ${toMoneyString(available)}.`,
    });
  if (issues.length > 0) throw Errors.validation(issues, 'The allocations are not valid.');
  return sum;
}

async function applyToDocuments(
  tx: Tx,
  direction: Direction,
  requests: AllocationRequest[],
  docs: Map<string, LockedDoc>,
  sign: 1 | -1,
): Promise<void> {
  for (const r of requests) {
    const doc = docs.get(r.documentId);
    if (!doc) continue;
    const paid = doc.paid.plus(new Decimal(r.amount).times(sign));
    doc.paid = paid;
    if (direction === 'RECEIPT') {
      await tx.invoice.update({
        where: { id: doc.id },
        data: {
          amountPaid: toMoneyString(paid),
          status: paidStatus(doc.total, paid, 'ISSUED', 'PARTIALLY_PAID', 'PAID'),
        },
      });
    } else {
      await tx.vendorBill.update({
        where: { id: doc.id },
        data: {
          amountPaid: toMoneyString(paid),
          status: paidStatus(doc.total, paid, 'OPEN', 'PARTIALLY_PAID', 'PAID'),
        },
      });
    }
  }
}

async function assertParty(tx: Tx, direction: Direction, partyId: string): Promise<string> {
  if (direction === 'RECEIPT') {
    const c = await tx.client.findUnique({ where: { id: partyId } });
    if (!c) throw Errors.validation([{ path: 'partyId', message: 'Client not found.' }]);
    return c.name;
  }
  const v = await tx.vendor.findUnique({ where: { id: partyId } });
  if (!v) throw Errors.validation([{ path: 'partyId', message: 'Vendor not found.' }]);
  return v.name;
}

/**
 * Records a receipt or a vendor payment (ACCOUNTING_RULES.md §4.2/§4.3):
 * Receipt:  Dr bank (amount) · Cr AR (allocated) · Cr Customer Advances (unallocated)
 * Payment:  Dr AP (allocated) · Dr Vendor Advances (unallocated) · Cr bank (amount)
 */
export async function recordPayment(
  tx: Tx,
  input: PaymentInput,
  actor: PostingActor,
  /** Only the Razorpay processor records receipts into the gateway clearing account. */
  options: { gateway?: boolean } = {},
): Promise<string> {
  const { direction } = input;
  const partyName = await assertParty(tx, direction, input.partyId);
  const bank = await tx.bankAccount.findUnique({
    where: { id: input.bankAccountId },
    include: { account: true },
  });
  if (
    !bank?.isActive ||
    !bank.account.isActive ||
    (bank.kind === 'GATEWAY') !== (options.gateway === true)
  )
    throw Errors.validation([
      { path: 'bankAccountId', message: 'Choose an active bank or cash account.' },
    ]);

  const amount = new Decimal(input.amount);
  const docs = await lockDocuments(
    tx,
    direction,
    input.allocations.map((a) => a.documentId),
  );
  const allocated = validateAllocations(
    direction,
    input.partyId,
    input.paymentDate,
    input.allocations,
    docs,
    amount,
  );
  const unallocated = amount.minus(allocated);

  const id = uuidv7();
  const isReceipt = direction === 'RECEIPT';
  const paymentNumber = await nextFormattedNumber(
    tx,
    isReceipt ? 'RECEIPT' : 'DISBURSEMENT',
    isReceipt ? 'RCT' : 'PAY',
    input.paymentDate,
  );
  const control = await accountForRole(tx, isReceipt ? 'ACCOUNTS_RECEIVABLE' : 'ACCOUNTS_PAYABLE');
  const advance = await accountForRole(tx, isReceipt ? 'CUSTOMER_ADVANCES' : 'VENDOR_ADVANCES');
  const money = (d: Decimal) => toMoneyString(d);

  const lines = isReceipt
    ? [
        { accountId: bank.accountId, debit: money(amount), credit: '0', description: partyName },
        ...(allocated.isZero()
          ? []
          : [{ accountId: control, debit: '0', credit: money(allocated) }]),
        ...(unallocated.isZero()
          ? []
          : [
              {
                accountId: advance,
                debit: '0',
                credit: money(unallocated),
                description: 'Unallocated receipt (advance)',
              },
            ]),
      ]
    : [
        ...(allocated.isZero()
          ? []
          : [{ accountId: control, debit: money(allocated), credit: '0' }]),
        ...(unallocated.isZero()
          ? []
          : [
              {
                accountId: advance,
                debit: money(unallocated),
                credit: '0',
                description: 'Unallocated payment (advance)',
              },
            ]),
        { accountId: bank.accountId, debit: '0', credit: money(amount), description: partyName },
      ];

  const entry = await postEntry(
    tx,
    {
      entryDate: input.paymentDate,
      description: `${isReceipt ? 'Receipt' : 'Payment'} ${paymentNumber} · ${partyName}`,
      sourceType: 'PAYMENT',
      sourceId: id,
      postingEvent: isReceipt ? 'RECEIPT_RECORDED' : 'PAYMENT_RECORDED',
      lines,
    },
    actor,
  );

  await tx.payment.create({
    data: {
      id,
      paymentNumber,
      direction,
      clientId: isReceipt ? input.partyId : null,
      vendorId: isReceipt ? null : input.partyId,
      paymentDate: dateFromIso(input.paymentDate),
      amount: money(amount),
      bankAccountId: bank.id,
      method: input.method,
      reference: input.reference,
      notes: input.notes,
      journalEntryId: entry.id,
      createdById: actor.userId,
      allocations: {
        create: input.allocations.map((a) => ({
          ...(isReceipt ? { invoiceId: a.documentId } : { vendorBillId: a.documentId }),
          amount: a.amount,
          allocationDate: dateFromIso(input.paymentDate),
        })),
      },
    },
  });
  await applyToDocuments(tx, direction, input.allocations, docs, 1);
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: isReceipt ? 'payment.receipt_recorded' : 'payment.disbursement_recorded',
      entityType: 'payment',
      entityId: id,
      after: toAuditJson({ ...input, paymentNumber, entryNumber: entry.entryNumber }),
    },
    actor.meta,
  );
  return id;
}

async function lockPayment(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM payments WHERE id = ${id} FOR UPDATE`;
  const p = await tx.payment.findUnique({ where: { id }, include: { allocations: true } });
  if (!p) throw Errors.notFound('Payment');
  return p;
}

function activeAllocated(p: {
  allocations: { amount: { toFixed(dp: number): string }; voidedAt: Date | null }[];
}): Decimal {
  return p.allocations
    .filter((a) => a.voidedAt === null)
    .reduce((acc, a) => acc.plus(m(a.amount)), new Decimal(0));
}

/** Applies an unallocated balance (advance) to open documents: Dr Customer Advances · Cr AR (or the vendor mirror). */
export async function applyAdvance(
  tx: Tx,
  paymentId: string,
  input: { allocationDate: string; allocations: AllocationRequest[] },
  actor: PostingActor,
): Promise<void> {
  const p = await lockPayment(tx, paymentId);
  if (p.status !== 'POSTED') throw Errors.businessRule('This payment is void.');
  const paymentDate = isoFromDate(p.paymentDate);
  if (input.allocationDate < paymentDate)
    throw Errors.validation([
      { path: 'allocationDate', message: `Cannot be before the payment date (${paymentDate}).` },
    ]);
  const partyId = p.clientId ?? p.vendorId ?? '';
  const available = new Decimal(m(p.amount)).minus(activeAllocated(p));
  const docs = await lockDocuments(
    tx,
    p.direction,
    input.allocations.map((a) => a.documentId),
  );
  const sum = validateAllocations(
    p.direction,
    partyId,
    input.allocationDate,
    input.allocations,
    docs,
    available,
  );

  const isReceipt = p.direction === 'RECEIPT';
  const control = await accountForRole(tx, isReceipt ? 'ACCOUNTS_RECEIVABLE' : 'ACCOUNTS_PAYABLE');
  const advance = await accountForRole(tx, isReceipt ? 'CUSTOMER_ADVANCES' : 'VENDOR_ADVANCES');
  const amount = toMoneyString(sum);
  const batchId = uuidv7();
  const entry = await postEntry(
    tx,
    {
      entryDate: input.allocationDate,
      description: `Advance from ${p.paymentNumber} applied to ${input.allocations.map((a) => docs.get(a.documentId)?.number ?? '').join(', ')}`,
      sourceType: 'PAYMENT_APPLICATION',
      sourceId: batchId,
      postingEvent: 'ADVANCE_APPLIED',
      lines: isReceipt
        ? [
            { accountId: advance, debit: amount, credit: '0' },
            { accountId: control, debit: '0', credit: amount },
          ]
        : [
            { accountId: control, debit: amount, credit: '0' },
            { accountId: advance, debit: '0', credit: amount },
          ],
    },
    actor,
  );
  await tx.paymentAllocation.createMany({
    data: input.allocations.map((a) => ({
      paymentId,
      ...(isReceipt ? { invoiceId: a.documentId } : { vendorBillId: a.documentId }),
      amount: a.amount,
      allocationDate: dateFromIso(input.allocationDate),
      journalEntryId: entry.id,
    })),
  });
  await applyToDocuments(tx, p.direction, input.allocations, docs, 1);
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'payment.advance_applied',
      entityType: 'payment',
      entityId: paymentId,
      after: toAuditJson({ ...input, entryNumber: entry.entryNumber }),
    },
    actor.meta,
  );
}

/**
 * Voids a payment: reverses its posting and any advance applications, releases its allocations and
 * restores the documents' outstanding balances. History is kept (nothing is deleted).
 */
export async function voidPayment(
  tx: Tx,
  paymentId: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<void> {
  const p = await lockPayment(tx, paymentId);
  if (p.status === 'VOID') throw new AppError(409, 'CONFLICT', 'This payment is already void.');
  if (await tx.razorpayPayment.findUnique({ where: { paymentId } }))
    throw Errors.businessRule(
      'This receipt was captured by Razorpay. Money that Razorpay captured is refunded through Razorpay, not voided here.',
    );
  const active = p.allocations.filter((a) => a.voidedAt === null);
  const docIds = active.map((a) => a.invoiceId ?? a.vendorBillId ?? '');
  const docs = await lockDocuments(tx, p.direction, docIds);

  const reason = `${p.paymentNumber} voided: ${input.reason}`;
  const applicationEntries = [
    ...new Set(active.map((a) => a.journalEntryId).filter((j): j is string => j !== null)),
  ];
  for (const entryId of applicationEntries)
    await reverseEntry(tx, entryId, { reversalDate: input.date, reason }, actor);
  await reverseEntry(tx, p.journalEntryId, { reversalDate: input.date, reason }, actor);

  await applyToDocuments(
    tx,
    p.direction,
    active.map((a) => ({ documentId: a.invoiceId ?? a.vendorBillId ?? '', amount: m(a.amount) })),
    docs,
    -1,
  );
  await tx.paymentAllocation.updateMany({
    where: { paymentId, voidedAt: null },
    data: { voidedAt: new Date() },
  });
  await tx.payment.update({
    where: { id: paymentId },
    data: { status: 'VOID', voidedAt: new Date() },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'payment.voided',
      entityType: 'payment',
      entityId: paymentId,
      metadata: { reason: input.reason, date: input.date },
    },
    actor.meta,
  );
}

// ── Queries ─────────────────────────────────────────────────────────────

const include = {
  client: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true } },
  bankAccount: { include: { account: { select: { name: true } } } },
  allocations: true,
} as const;
type PaymentRow = Prisma.PaymentGetPayload<{ include: typeof include }>;

function summary(p: PaymentRow): PaymentSummaryDto {
  const allocated = activeAllocated(p);
  const party = p.client
    ? { ...p.client, type: 'CLIENT' as const }
    : { id: p.vendor?.id ?? '', name: p.vendor?.name ?? '', type: 'VENDOR' as const };
  return {
    id: p.id,
    paymentNumber: p.paymentNumber,
    direction: p.direction,
    status: p.status,
    paymentDate: isoFromDate(p.paymentDate),
    amount: m(p.amount),
    allocated: toMoneyString(allocated),
    unallocated:
      p.status === 'VOID' ? '0.00' : toMoneyString(new Decimal(m(p.amount)).minus(allocated)),
    method: p.method,
    reference: p.reference,
    party,
    bankAccount: { id: p.bankAccountId, name: p.bankAccount.account.name },
    createdAt: p.createdAt.toISOString(),
  };
}

export async function listPayments(
  db: Db,
  q: PaymentListQuery,
): Promise<{ data: PaymentSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.PaymentWhereInput = {
    ...(q.direction ? { direction: q.direction } : {}),
    ...(q.partyId ? { OR: [{ clientId: q.partyId }, { vendorId: q.partyId }] } : {}),
    ...(q.from || q.to
      ? {
          paymentDate: {
            ...(q.from ? { gte: dateFromIso(q.from) } : {}),
            ...(q.to ? { lte: dateFromIso(q.to) } : {}),
          },
        }
      : {}),
    ...(q.q
      ? {
          AND: [
            {
              OR: [
                { paymentNumber: { contains: q.q } },
                { reference: { contains: q.q } },
                { client: { name: { contains: q.q } } },
                { vendor: { name: { contains: q.q } } },
              ],
            },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.payment.count({ where }),
    db.payment.findMany({
      where,
      include,
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(summary), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function getPayment(db: Db, id: string): Promise<PaymentDto> {
  const p = await db.payment.findUnique({ where: { id }, include });
  if (!p) throw Errors.notFound('Payment');
  const allocations = await db.paymentAllocation.findMany({
    where: { paymentId: id },
    orderBy: { createdAt: 'asc' },
    include: {
      payment: { select: { paymentNumber: true } },
      invoice: { select: { id: true, invoiceNumber: true } },
      vendorBill: { select: { id: true, billNumber: true } },
    },
  });
  return {
    ...summary(p),
    notes: p.notes,
    journalEntryId: p.journalEntryId,
    allocations: allocations.map(allocationToDto),
  };
}
