import {
  Decimal,
  FINAL_SUBSCRIPTION_STATUSES,
  INTERVAL_MONTHS,
  addDays,
  addMonths,
  businessToday,
  cyclePeriod,
  cycleTotal,
  periodLabel,
  toMoneyString,
  type BillingCycleDto,
  type ContractDto,
  type ContractEventDto,
  type ContractListQuery,
  type ContractSummaryDto,
  type MaintenancePlanDto,
  type PaginationMeta,
  type SubscriptionDto,
  type SubscriptionStatus,
  type contractInputSchema,
  type contractStatusChangeSchema,
  type maintenancePlanInputSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { m } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { createInvoiceDraft, issueInvoice } from '../sales/invoices.service.js';

type PlanInput = z.output<typeof maintenancePlanInputSchema>;
type ContractInput = z.output<typeof contractInputSchema>;
type StatusChange = z.output<typeof contractStatusChangeSchema>;
type EventSource = 'USER' | 'RAZORPAY' | 'SYSTEM';

const rate = (v: { toString(): string }) => new Decimal(v.toString()).toString();
const isLive = (status: SubscriptionStatus) => !FINAL_SUBSCRIPTION_STATUSES.includes(status);

export async function addContractEvent(
  tx: Tx,
  contractId: string,
  type: string,
  detail: string,
  source: EventSource,
  actorUserId: string | null,
): Promise<void> {
  await tx.contractEvent.create({
    data: { contractId, type, detail: detail.slice(0, 500), source, actorUserId },
  });
}

// ── Plans ─────────────────────────────────────────────────────────────────

export async function listPlans(db: Db): Promise<MaintenancePlanDto[]> {
  const rows = await db.maintenancePlan.findMany({
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: { _count: { select: { contracts: true } } },
  });
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    interval: p.interval,
    price: m(p.price),
    taxType: p.taxType,
    taxRate: rate(p.taxRate),
    cycleTotal: cycleTotal(m(p.price), p.taxType, rate(p.taxRate)),
    isActive: p.isActive,
    contractCount: p._count.contracts,
  }));
}

export async function savePlan(
  tx: Tx,
  id: string | null,
  input: PlanInput,
  actor: PostingActor,
): Promise<string> {
  const data = {
    name: input.name,
    description: input.description,
    interval: input.interval,
    price: input.price,
    taxType: input.taxType,
    taxRate: input.taxType === 'NONE' ? '0' : input.taxRate,
    isActive: input.isActive,
  };
  const existing = id ? await tx.maintenancePlan.findUnique({ where: { id } }) : null;
  if (id && !existing) throw Errors.notFound('Plan');
  const planId = id
    ? (await tx.maintenancePlan.update({ where: { id }, data })).id
    : (await tx.maintenancePlan.create({ data })).id;
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: id ? 'amc.plan_updated' : 'amc.plan_created',
      entityType: 'maintenance_plan',
      entityId: planId,
      ...(existing ? { before: toAuditJson(existing) } : {}),
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return planId;
}

// ── Contracts ─────────────────────────────────────────────────────────────

export async function lockContract(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM maintenance_contracts WHERE id = ${id} FOR UPDATE`;
  const c = await tx.maintenanceContract.findUnique({
    where: { id },
    include: { client: true, subscriptions: true, _count: { select: { cycles: true } } },
  });
  if (!c) throw Errors.notFound('Contract');
  return c;
}

async function assertContractRefs(tx: Tx, input: ContractInput): Promise<void> {
  const client = await tx.client.findUnique({ where: { id: input.clientId } });
  if (!client) throw Errors.validation([{ path: 'clientId', message: 'Client not found.' }]);
  if (client.status !== 'ACTIVE')
    throw Errors.validation([{ path: 'clientId', message: 'This client is archived.' }]);
  const plan = await tx.maintenancePlan.findUnique({ where: { id: input.planId } });
  if (!plan) throw Errors.validation([{ path: 'planId', message: 'Plan not found.' }]);
  if (input.websiteId) {
    const site = await tx.website.findUnique({ where: { id: input.websiteId } });
    if (site?.clientId !== input.clientId)
      throw Errors.validation([
        { path: 'websiteId', message: "Choose one of this client's websites." },
      ]);
  }
}

const contractData = (input: ContractInput) => ({
  clientId: input.clientId,
  websiteId: input.websiteId,
  planId: input.planId,
  description: input.description,
  interval: input.interval,
  agreedPrice: input.agreedPrice,
  taxType: input.taxType,
  taxRate: input.taxType === 'NONE' ? '0' : input.taxRate,
  startDate: dateFromIso(input.startDate),
  endDate: input.endDate ? dateFromIso(input.endDate) : null,
  autoRenew: input.autoRenew,
  billingMethod: input.billingMethod,
  notes: input.notes,
});

export async function createContract(
  tx: Tx,
  input: ContractInput,
  actor: PostingActor,
): Promise<string> {
  await assertContractRefs(tx, input);
  const contractNumber = await nextFormattedNumber(tx, 'AMC_CONTRACT', 'AMC', businessToday());
  const c = await tx.maintenanceContract.create({
    data: {
      ...contractData(input),
      contractNumber,
      nextBillingDate: dateFromIso(input.startDate),
      createdById: actor.userId,
    },
  });
  await addContractEvent(
    tx,
    c.id,
    'CREATED',
    `Contract ${contractNumber} created (${input.billingMethod === 'RAZORPAY' ? 'Razorpay autopay' : 'manual invoicing'}).`,
    'USER',
    actor.userId,
  );
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'amc.contract_created',
      entityType: 'maintenance_contract',
      entityId: c.id,
      after: toAuditJson({ ...input, contractNumber }),
    },
    actor.meta,
  );
  return c.id;
}

export async function updateContract(
  tx: Tx,
  id: string,
  input: ContractInput,
  actor: PostingActor,
): Promise<void> {
  const c = await lockContract(tx, id);
  if (c.status === 'CANCELLED' || c.status === 'EXPIRED')
    throw Errors.businessRule('Cancelled or expired contracts cannot be edited.');
  await assertContractRefs(tx, input);
  const live = c.subscriptions.find((s) => isLive(s.status));
  const changedBilling =
    m(c.agreedPrice) !== new Decimal(input.agreedPrice).toFixed(2) ||
    c.taxType !== input.taxType ||
    rate(c.taxRate) !== new Decimal(input.taxType === 'NONE' ? '0' : input.taxRate).toString() ||
    c.interval !== input.interval ||
    c.billingMethod !== input.billingMethod;
  if (live && changedBilling)
    throw Errors.businessRule(
      'Price, tax, interval and billing method are fixed while a Razorpay subscription is active. Cancel the subscription first.',
    );
  if (c.clientId !== input.clientId && c._count.cycles > 0)
    throw Errors.businessRule('The client cannot change after a cycle has been invoiced.');
  const billed = c._count.cycles > 0;
  if (billed && (c.interval !== input.interval || isoFromDate(c.startDate) !== input.startDate))
    throw Errors.businessRule(
      'The interval and start date cannot change after a cycle has been invoiced.',
    );
  await tx.maintenanceContract.update({
    where: { id },
    data: {
      ...contractData(input),
      ...(billed ? {} : { nextBillingDate: dateFromIso(input.startDate) }),
    },
  });
  await addContractEvent(tx, id, 'UPDATED', 'Contract details updated.', 'USER', actor.userId);
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'amc.contract_updated',
      entityType: 'maintenance_contract',
      entityId: id,
      before: toAuditJson(c),
      after: toAuditJson(input),
    },
    actor.meta,
  );
}

export async function changeContractStatus(
  tx: Tx,
  id: string,
  input: StatusChange,
  actor: PostingActor,
): Promise<void> {
  const c = await lockContract(tx, id);
  if (c.status === input.status) return;
  if (c.status === 'CANCELLED' || c.status === 'EXPIRED')
    throw Errors.businessRule('This contract has ended and cannot be changed.');
  if (input.status !== 'ACTIVE' && c.subscriptions.some((s) => isLive(s.status)))
    throw Errors.businessRule(
      'Razorpay would keep charging this customer. Cancel the Razorpay subscription first.',
    );
  await tx.maintenanceContract.update({
    where: { id },
    data: {
      status: input.status,
      ...(input.status === 'CANCELLED' ? { nextBillingDate: null } : {}),
    },
  });
  await addContractEvent(
    tx,
    id,
    `STATUS_${input.status}`,
    `${c.status} → ${input.status}: ${input.reason}`,
    'USER',
    actor.userId,
  );
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'amc.contract_status_changed',
      entityType: 'maintenance_contract',
      entityId: id,
      before: { status: c.status },
      after: { status: input.status, reason: input.reason },
    },
    actor.meta,
  );
}

// ── Billing cycles ────────────────────────────────────────────────────────

type LockedContract = Awaited<ReturnType<typeof lockContract>>;

/**
 * Issues the invoice for one billing cycle (agreed price + GST, AMC business line) and records the
 * cycle. The (contract, period start) unique key makes double-billing a cycle impossible.
 */
export async function billCycle(
  tx: Tx,
  c: LockedContract,
  input: {
    periodStart: string;
    issueDate: string;
    source: 'MANUAL' | 'RAZORPAY';
    subscriptionId?: string;
    providerPaymentId?: string;
  },
  actor: PostingActor,
): Promise<{ cycleId: string; invoiceId: string; total: string }> {
  const vertical = await tx.businessVertical.findUnique({ where: { key: 'AMC' } });
  if (!vertical?.isActive) throw Errors.businessRule('The AMC business line is not active.');
  const period = cyclePeriod(input.periodStart, c.interval);
  const label = periodLabel(period.start, period.end);
  const dueDate = input.periodStart > input.issueDate ? input.periodStart : input.issueDate;
  const invoiceId = await createInvoiceDraft(
    tx,
    {
      clientId: c.clientId,
      issueDate: input.issueDate,
      dueDate,
      notes: `Maintenance contract ${c.contractNumber} · ${label}`,
      terms: null,
      lines: [
        {
          description: `${c.description} (${c.contractNumber}) · ${label}`,
          quantity: '1',
          unitPrice: m(c.agreedPrice),
          discount: '0',
          taxType: c.taxType,
          taxRate: rate(c.taxRate),
          verticalId: vertical.id,
        },
      ],
    },
    actor,
  );
  await tx.invoice.update({
    where: { id: invoiceId },
    data: { sourceType: 'AMC_CONTRACT', sourceId: c.id },
  });
  await issueInvoice(tx, invoiceId, actor);
  const last = await tx.subscriptionBillingCycle.aggregate({
    where: { contractId: c.id },
    _max: { cycleNo: true },
  });
  const cycle = await tx.subscriptionBillingCycle.create({
    data: {
      contractId: c.id,
      subscriptionId: input.subscriptionId ?? null,
      cycleNo: (last._max.cycleNo ?? 0) + 1,
      periodStart: dateFromIso(period.start),
      periodEnd: dateFromIso(period.end),
      source: input.source,
      invoiceId,
      providerPaymentId: input.providerPaymentId ?? null,
    },
  });
  const next = addMonths(period.start, INTERVAL_MONTHS[c.interval]);
  const current = c.nextBillingDate ? isoFromDate(c.nextBillingDate) : null;
  const endDate = c.endDate ? isoFromDate(c.endDate) : null;
  const nextBilling = current && current > next ? current : next;
  await tx.maintenanceContract.update({
    where: { id: c.id },
    data: {
      nextBillingDate: endDate && nextBilling > endDate ? null : dateFromIso(nextBilling),
    },
  });
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  await addContractEvent(
    tx,
    c.id,
    'CYCLE_BILLED',
    `Invoice ${inv.invoiceNumber ?? ''} issued for ${label} (${m(inv.total)}).`,
    input.source === 'RAZORPAY' ? 'RAZORPAY' : 'USER',
    actor.userId,
  );
  return { cycleId: cycle.id, invoiceId, total: m(inv.total) };
}

/** Manual billing: invoices the next cycle (up to 30 days ahead of its start). */
export async function billNextCycle(tx: Tx, id: string, actor: PostingActor): Promise<string> {
  const c = await lockContract(tx, id);
  const today = businessToday();
  if (c.status !== 'ACTIVE') throw Errors.businessRule('Only active contracts can be billed.');
  if (c.billingMethod !== 'MANUAL')
    throw Errors.businessRule(
      'Razorpay contracts are invoiced automatically when a charge succeeds.',
    );
  if (!c.nextBillingDate) throw Errors.businessRule('This contract has no further cycles to bill.');
  const start = isoFromDate(c.nextBillingDate);
  if (start > addDays(today, 30))
    throw Errors.businessRule(`The next cycle starts on ${start}. Bill it from 30 days before.`);
  const { invoiceId } = await billCycle(
    tx,
    c,
    { periodStart: start, issueDate: today, source: 'MANUAL' },
    actor,
  );
  return invoiceId;
}

// ── Queries ───────────────────────────────────────────────────────────────

export function subscriptionDto(s: Prisma.SubscriptionGetPayload<object>): SubscriptionDto {
  return {
    id: s.id,
    mode: s.mode === 'live' ? 'live' : 'test',
    providerSubscriptionId: s.providerSubscriptionId,
    status: s.status,
    statusAt: s.statusAt.toISOString(),
    authLink: s.authLink,
    totalCount: s.totalCount,
    paidCount: s.paidCount,
    remainingCount: s.remainingCount,
    currentStart: s.currentStart?.toISOString() ?? null,
    currentEnd: s.currentEnd?.toISOString() ?? null,
    chargeAt: s.chargeAt?.toISOString() ?? null,
    failedPaymentCount: s.failedPaymentCount,
    lastFailureReason: s.lastFailureReason,
    cycleAmount: m(s.cycleAmount),
    createdAt: s.createdAt.toISOString(),
  };
}

const summaryInclude = {
  client: { select: { id: true, name: true } },
  website: { select: { id: true, name: true } },
  plan: { select: { id: true, name: true } },
  subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.MaintenanceContractInclude;

function summaryDto(
  c: Prisma.MaintenanceContractGetPayload<{ include: typeof summaryInclude }>,
): ContractSummaryDto {
  return {
    id: c.id,
    contractNumber: c.contractNumber,
    client: c.client,
    website: c.website,
    plan: c.plan,
    description: c.description,
    interval: c.interval,
    agreedPrice: m(c.agreedPrice),
    cycleTotal: cycleTotal(m(c.agreedPrice), c.taxType, rate(c.taxRate)),
    billingMethod: c.billingMethod,
    status: c.status,
    startDate: isoFromDate(c.startDate),
    endDate: c.endDate ? isoFromDate(c.endDate) : null,
    nextBillingDate: c.nextBillingDate ? isoFromDate(c.nextBillingDate) : null,
    subscriptionStatus: c.subscriptions[0]?.status ?? null,
  };
}

export async function listContracts(
  db: Db,
  q: ContractListQuery,
): Promise<{ data: ContractSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.MaintenanceContractWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.clientId ? { clientId: q.clientId } : {}),
    ...(q.q
      ? {
          OR: [
            { contractNumber: { contains: q.q } },
            { description: { contains: q.q } },
            { client: { name: { contains: q.q } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.maintenanceContract.count({ where }),
    db.maintenanceContract.findMany({
      where,
      include: summaryInclude,
      orderBy: [{ status: 'asc' }, { nextBillingDate: 'asc' }, { contractNumber: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return {
    data: rows.map(summaryDto),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

export async function getContract(db: Db, id: string): Promise<ContractDto> {
  const c = await db.maintenanceContract.findUnique({
    where: { id },
    include: {
      ...summaryInclude,
      subscriptions: { orderBy: { createdAt: 'desc' } },
      cycles: { orderBy: { cycleNo: 'desc' }, include: { invoice: true } },
      events: {
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { actor: { select: { name: true } } },
      },
    },
  });
  if (!c) throw Errors.notFound('Contract');
  const active = c.cycles.filter((cy) => cy.invoice.status !== 'VOID');
  const invoiced = active.reduce((a, cy) => a.plus(m(cy.invoice.total)), new Decimal(0));
  const collected = active.reduce((a, cy) => a.plus(m(cy.invoice.amountPaid)), new Decimal(0));
  const cycles: BillingCycleDto[] = c.cycles.map((cy) => ({
    id: cy.id,
    cycleNo: cy.cycleNo,
    periodStart: isoFromDate(cy.periodStart),
    periodEnd: isoFromDate(cy.periodEnd),
    source: cy.source === 'RAZORPAY' ? 'RAZORPAY' : 'MANUAL',
    invoiceId: cy.invoiceId,
    invoiceNumber: cy.invoice.invoiceNumber,
    invoiceStatus: cy.invoice.status,
    total: m(cy.invoice.total),
    amountPaid: m(cy.invoice.amountPaid),
    providerPaymentId: cy.providerPaymentId,
    createdAt: cy.createdAt.toISOString(),
  }));
  const events: ContractEventDto[] = c.events.map((e) => ({
    id: e.id,
    type: e.type,
    detail: e.detail,
    source: e.source === 'RAZORPAY' || e.source === 'SYSTEM' ? e.source : 'USER',
    actor: e.actor?.name ?? null,
    createdAt: e.createdAt.toISOString(),
  }));
  const [current, ...past] = c.subscriptions;
  const liveSub = current && isLive(current.status) ? current : null;
  const today = businessToday();
  const next = c.nextBillingDate ? isoFromDate(c.nextBillingDate) : null;
  return {
    ...summaryDto({ ...c, subscriptions: c.subscriptions.slice(0, 1) }),
    taxType: c.taxType,
    taxRate: rate(c.taxRate),
    autoRenew: c.autoRenew,
    notes: c.notes,
    invoiced: toMoneyString(invoiced),
    collected: toMoneyString(collected),
    outstanding: toMoneyString(invoiced.minus(collected)),
    subscription: liveSub ? subscriptionDto(liveSub) : null,
    pastSubscriptions: (liveSub ? past : c.subscriptions).map(subscriptionDto),
    cycles,
    events,
    canBillNextCycle:
      c.status === 'ACTIVE' &&
      c.billingMethod === 'MANUAL' &&
      next !== null &&
      next <= addDays(today, 30),
  };
}
