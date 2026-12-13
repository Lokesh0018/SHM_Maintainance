import {
  Decimal,
  toMoneyString,
  type PaginationMeta,
  type PurchaseOrderDto,
  type PurchaseOrderSummaryDto,
  type purchaseOrderInputSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { computeDocument, lineColumns, m, totalColumns } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { createBillDraft } from './bills.service.js';

type PoInput = z.output<typeof purchaseOrderInputSchema>;
const rate = (v: { toFixed(dp: number): string }) => new Decimal(v.toFixed(4)).toString();
const POSTED = ['OPEN', 'PARTIALLY_PAID', 'PAID'];

async function assertRefs(tx: Tx, input: PoInput) {
  const v = await tx.vendor.findUnique({ where: { id: input.vendorId } });
  if (v?.status !== 'ACTIVE')
    throw Errors.validation([{ path: 'vendorId', message: 'Choose an active vendor.' }]);
  const ids = [...new Set(input.lines.map((l) => l.accountId))];
  const accounts = await tx.account.findMany({ where: { id: { in: ids } } });
  if (
    accounts.length !== ids.length ||
    accounts.some((a) => a.isGroup || !a.isActive || !['EXPENSE', 'ASSET'].includes(a.accountType))
  )
    throw Errors.validation([
      { path: 'lines', message: 'Choose active expense or asset accounts.' },
    ]);
}

function poData(input: PoInput) {
  const { lines, totals } = computeDocument(input.lines);
  return {
    vendorId: input.vendorId,
    orderDate: dateFromIso(input.orderDate),
    expectedDate: input.expectedDate ? dateFromIso(input.expectedDate) : null,
    notes: input.notes,
    ...totalColumns(totals),
    lines: { create: lines.map((l) => ({ ...lineColumns(l), accountId: l.accountId })) },
  };
}

/** Purchase orders are commitments: nothing is posted until a bill is recorded against them. */
export async function savePurchaseOrder(
  tx: Tx,
  id: string | null,
  input: PoInput,
  actor: PostingActor,
): Promise<string> {
  await assertRefs(tx, input);
  if (id) {
    await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id} FOR UPDATE`;
    const po = await tx.purchaseOrder.findUnique({ where: { id } });
    if (!po) throw Errors.notFound('Purchase order');
    if (po.status !== 'DRAFT')
      throw Errors.businessRule('Only draft purchase orders can be edited.');
    await tx.purchaseOrderLine.deleteMany({ where: { orderId: id } });
    await tx.purchaseOrder.update({ where: { id }, data: poData(input) });
  } else {
    const orderNumber = await nextFormattedNumber(tx, 'PURCHASE_ORDER', 'PO', input.orderDate);
    id = (await tx.purchaseOrder.create({ data: { ...poData(input), orderNumber } })).id;
  }
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'purchase_order.saved',
      entityType: 'purchase_order',
      entityId: id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return id;
}

export async function setPurchaseOrderStatus(
  tx: Tx,
  id: string,
  status: 'ISSUED' | 'CLOSED' | 'CANCELLED',
  actor: PostingActor,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id} FOR UPDATE`;
  const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { bills: true } });
  if (!po) throw Errors.notFound('Purchase order');
  const allowed: Record<string, string[]> = {
    ISSUED: ['DRAFT', 'CLOSED'],
    CLOSED: ['ISSUED'],
    CANCELLED: ['DRAFT', 'ISSUED'],
  };
  if (!allowed[status]?.includes(po.status))
    throw Errors.businessRule(
      `A ${po.status.toLowerCase()} order cannot become ${status.toLowerCase()}.`,
    );
  if (status === 'CANCELLED' && po.bills.some((b) => b.status !== 'VOID'))
    throw Errors.businessRule('An order with bills cannot be cancelled. Close it instead.');
  await tx.purchaseOrder.update({ where: { id }, data: { status } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'purchase_order.status',
      entityType: 'purchase_order',
      entityId: id,
      metadata: { from: po.status, to: status },
    },
    actor.meta,
  );
}

/**
 * Creates a DRAFT vendor bill from the order (PO → bill → payment). The expense is posted only when
 * the bill is recorded, and only for what the bill says.
 */
export async function billFromOrder(
  tx: Tx,
  id: string,
  input: { vendorBillNumber: string; billDate: string; dueDate: string },
  actor: PostingActor,
): Promise<string> {
  await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id} FOR UPDATE`;
  const po = await tx.purchaseOrder.findUnique({
    where: { id },
    include: { lines: { orderBy: { lineNo: 'asc' } }, bills: true },
  });
  if (!po) throw Errors.notFound('Purchase order');
  if (po.status !== 'ISSUED')
    throw Errors.businessRule('Issue the purchase order before billing it.');
  if (po.bills.some((b) => b.status === 'DRAFT'))
    throw Errors.conflict('A draft bill for this order already exists. Record or delete it first.');
  const billId = await createBillDraft(
    tx,
    {
      vendorId: po.vendorId,
      vendorBillNumber: input.vendorBillNumber,
      billDate: input.billDate,
      dueDate: input.dueDate,
      notes: `Purchase order ${po.orderNumber}`,
      lines: po.lines.map((l) => ({
        description: l.description,
        quantity: new Decimal(l.quantity.toFixed(3)).toString(),
        unitPrice: m(l.unitPrice),
        discount: m(l.discount),
        taxType: l.taxType,
        taxRate: rate(l.taxRate),
        accountId: l.accountId,
      })),
    },
    actor,
  );
  await tx.vendorBill.update({ where: { id: billId }, data: { purchaseOrderId: id } });
  return billId;
}

const include = {
  vendor: { select: { id: true, name: true } },
  bills: true,
} satisfies Prisma.PurchaseOrderInclude;

function summary(
  po: Prisma.PurchaseOrderGetPayload<{ include: typeof include }>,
): PurchaseOrderSummaryDto {
  const posted = po.bills.filter((b) => POSTED.includes(b.status));
  const sum = (k: 'total' | 'taxableTotal' | 'amountPaid') =>
    posted.reduce((a, b) => a.plus(m(b[k])), new Decimal(0));
  const remaining = new Decimal(m(po.taxableTotal)).minus(sum('taxableTotal'));
  return {
    id: po.id,
    orderNumber: po.orderNumber,
    vendor: po.vendor,
    orderDate: isoFromDate(po.orderDate),
    expectedDate: po.expectedDate ? isoFromDate(po.expectedDate) : null,
    status: po.status,
    total: m(po.total),
    taxableTotal: m(po.taxableTotal),
    billed: toMoneyString(sum('total')),
    billedTaxable: toMoneyString(sum('taxableTotal')),
    paid: toMoneyString(sum('amountPaid')),
    remainingToBill: toMoneyString(Decimal.max(remaining, new Decimal(0))),
  };
}

export async function listPurchaseOrders(
  db: Db,
  q: { page: number; pageSize: number; status?: string | undefined; q?: string | undefined },
): Promise<{ data: PurchaseOrderSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.PurchaseOrderWhereInput = {
    ...(q.status ? { status: q.status as PurchaseOrderSummaryDto['status'] } : {}),
    ...(q.q
      ? { OR: [{ orderNumber: { contains: q.q } }, { vendor: { name: { contains: q.q } } }] }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.purchaseOrder.count({ where }),
    db.purchaseOrder.findMany({
      where,
      include,
      orderBy: { orderNumber: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(summary), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function getPurchaseOrder(db: Db, id: string): Promise<PurchaseOrderDto> {
  const po = await db.purchaseOrder.findUnique({
    where: { id },
    include: { ...include, lines: { orderBy: { lineNo: 'asc' }, include: { account: true } } },
  });
  if (!po) throw Errors.notFound('Purchase order');
  return {
    ...summary(po),
    notes: po.notes,
    lines: po.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      description: l.description,
      verticalId: '',
      accountId: l.accountId,
      accountName: `${l.account.code} ${l.account.name}`,
      quantity: new Decimal(l.quantity.toFixed(3)).toString(),
      unitPrice: m(l.unitPrice),
      discount: m(l.discount),
      taxType: l.taxType,
      taxRate: rate(l.taxRate),
      taxable: m(l.taxable),
      tax: m(l.tax),
      total: m(l.total),
    })),
    bills: po.bills.map((b) => ({
      id: b.id,
      number: b.billNumber,
      status: b.status,
      total: m(b.total),
      paid: m(b.amountPaid),
    })),
  };
}
