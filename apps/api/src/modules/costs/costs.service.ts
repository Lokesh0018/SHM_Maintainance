import {
  COST_CATEGORIES_FOR,
  Decimal,
  PERMISSIONS,
  toMoneyString,
  type AllocatableLineDto,
  type CostAllocationDto,
  type CostCategory,
  type CostTarget,
  type Permission,
  type costAllocationInputSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Db, Tx } from '../../lib/db.js';
import { isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import type { RequestMeta } from '../../http/route.js';
import type { AuthContext } from '../../types/express.js';
import { recordAudit } from '../audit/audit.service.js';
import { m } from '../documents/document-lines.js';

/** Bill statuses whose expense is posted (allocations of void bills drop out of every total). */
const POSTED_BILL = ['OPEN', 'PARTIALLY_PAID', 'PAID'] as const;

export const COST_PERMISSIONS: Record<CostTarget, { read: Permission; write: Permission }> = {
  PROJECT: { read: PERMISSIONS.PROJECTS_READ, write: PERMISSIONS.PROJECTS_WRITE },
  BATCH: { read: PERMISSIONS.TRAINING_READ, write: PERMISSIONS.TRAINING_WRITE },
  MARKETING_CONTRACT: { read: PERMISSIONS.MARKETING_READ, write: PERMISSIONS.MARKETING_WRITE },
};

export function assertCostAccess(auth: AuthContext, target: CostTarget, mode: 'read' | 'write') {
  if (!auth.user.permissions.includes(COST_PERMISSIONS[target][mode])) throw Errors.forbidden();
}

async function targetExists(db: Db | Tx, type: CostTarget, id: string): Promise<boolean> {
  const q = { where: { id }, select: { id: true } } as const;
  if (type === 'PROJECT') return (await db.project.findUnique(q)) !== null;
  if (type === 'BATCH') return (await db.trainingBatch.findUnique(q)) !== null;
  return (await db.marketingContract.findUnique(q)) !== null;
}

async function allocatedOn(db: Db | Tx, lineId: string): Promise<Decimal> {
  const agg = await db.costAllocation.aggregate({
    where: { vendorBillLineId: lineId },
    _sum: { amount: true },
  });
  return new Decimal(agg._sum.amount ? m(agg._sum.amount) : '0');
}

/** Lines of a posted bill with the amount (before GST) still free to allocate. */
export async function allocatableLines(db: Db, billId: string): Promise<AllocatableLineDto[]> {
  const bill = await db.vendorBill.findUnique({
    where: { id: billId },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!bill) throw Errors.notFound('Bill');
  if (!(POSTED_BILL as readonly string[]).includes(bill.status))
    throw Errors.businessRule('Only recorded (posted) bills can be allocated.');
  const out: AllocatableLineDto[] = [];
  for (const l of bill.lines) {
    const allocated = await allocatedOn(db, l.id);
    out.push({
      id: l.id,
      description: l.description,
      taxable: m(l.taxable),
      allocated: toMoneyString(allocated),
      available: toMoneyString(new Decimal(m(l.taxable)).minus(allocated)),
    });
  }
  return out;
}

/**
 * Allocates part of a posted bill line to a project, batch or marketing contract. Nothing is posted:
 * the bill already recorded the expense. The bill line is locked so concurrent allocations can never
 * exceed its amount before GST.
 */
export async function addAllocation(
  tx: Tx,
  input: z.output<typeof costAllocationInputSchema>,
  actor: { userId: string; meta: RequestMeta },
): Promise<string> {
  if (!COST_CATEGORIES_FOR[input.targetType].includes(input.category))
    throw Errors.validation([{ path: 'category', message: 'Not a category for this record.' }]);
  if (!(await targetExists(tx, input.targetType, input.targetId))) throw Errors.notFound('Record');
  await tx.$queryRaw`SELECT id FROM vendor_bill_lines WHERE id = ${input.vendorBillLineId} FOR UPDATE`;
  const line = await tx.vendorBillLine.findUnique({
    where: { id: input.vendorBillLineId },
    include: { bill: true },
  });
  if (!line)
    throw Errors.validation([{ path: 'vendorBillLineId', message: 'Bill line not found.' }]);
  if (!(POSTED_BILL as readonly string[]).includes(line.bill.status))
    throw Errors.businessRule('Only recorded (posted) bills can be allocated.');
  const available = new Decimal(m(line.taxable)).minus(await allocatedOn(tx, line.id));
  if (new Decimal(input.amount).gt(available))
    throw Errors.validation([
      {
        path: 'amount',
        message: `Only ${toMoneyString(available)} of this line is still unallocated.`,
      },
    ]);
  const row = await tx.costAllocation.create({
    data: {
      targetType: input.targetType,
      targetId: input.targetId,
      vendorBillLineId: line.id,
      category: input.category,
      amount: input.amount,
      notes: input.notes,
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'cost.allocated',
      entityType: input.targetType.toLowerCase(),
      entityId: input.targetId,
      metadata: {
        allocationId: row.id,
        billId: line.billId,
        billNumber: line.bill.billNumber,
        lineId: line.id,
        amount: input.amount,
        category: input.category,
      },
    },
    actor.meta,
  );
  return row.id;
}

export async function deleteAllocation(
  tx: Tx,
  id: string,
  actor: { userId: string; meta: RequestMeta },
): Promise<CostTarget> {
  const row = await tx.costAllocation.findUnique({ where: { id } });
  if (!row) throw Errors.notFound('Allocation');
  await tx.costAllocation.delete({ where: { id } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'cost.allocation_removed',
      entityType: row.targetType.toLowerCase(),
      entityId: row.targetId,
      metadata: { allocationId: id, lineId: row.vendorBillLineId, amount: m(row.amount) },
    },
    actor.meta,
  );
  return row.targetType as CostTarget;
}

export async function targetOfAllocation(db: Db, id: string): Promise<CostTarget> {
  const row = await db.costAllocation.findUnique({ where: { id }, select: { targetType: true } });
  if (!row) throw Errors.notFound('Allocation');
  return row.targetType as CostTarget;
}

export async function listAllocations(
  db: Db | Tx,
  type: CostTarget,
  id: string,
): Promise<CostAllocationDto[]> {
  const rows = await db.costAllocation.findMany({
    where: {
      targetType: type,
      targetId: id,
      billLine: { bill: { status: { in: [...POSTED_BILL] } } },
    },
    include: {
      billLine: { include: { bill: { include: { vendor: { select: { name: true } } } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((r) => ({
    id: r.id,
    category: r.category as CostCategory,
    amount: m(r.amount),
    notes: r.notes,
    bill: {
      id: r.billLine.bill.id,
      number: r.billLine.bill.billNumber,
      vendorName: r.billLine.bill.vendor.name,
      date: isoFromDate(r.billLine.bill.billDate),
    },
    lineDescription: r.billLine.description,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Total allocated cost per target (posted bills only). */
export async function costTotals(
  db: Db | Tx,
  type: CostTarget,
  ids: string[],
): Promise<Map<string, Decimal>> {
  const out = new Map<string, Decimal>(ids.map((id) => [id, new Decimal(0)]));
  if (ids.length === 0) return out;
  const rows = await db.costAllocation.groupBy({
    by: ['targetId'],
    where: {
      targetType: type,
      targetId: { in: ids },
      billLine: { bill: { status: { in: [...POSTED_BILL] } } },
    },
    _sum: { amount: true },
  });
  for (const r of rows) out.set(r.targetId, new Decimal(r._sum.amount ? m(r._sum.amount) : '0'));
  return out;
}
