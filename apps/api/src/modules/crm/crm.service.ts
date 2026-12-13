import {
  Decimal,
  LEAD_STATUSES,
  businessToday,
  financialYearOf,
  toMoneyString,
  type LeadDto,
  type LeadStatus,
  type PaginationMeta,
  type PipelineDto,
  type QuotationDto,
  type QuotationLineDto,
  type QuotationSummaryDto,
  type SalesOrderDto,
  type SalesOrderSummaryDto,
  type leadActivitySchema,
  type leadInputSchema,
  type leadListQuerySchema,
  type quotationDecisionSchema,
  type quotationInputSchema,
  type salesOrderInputSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { computeDocument, lineColumns, m, totalColumns } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { createInvoiceDraft } from '../sales/invoices.service.js';
import { invoiceFigures } from '../sales/module-invoice.js';

type LineIn = z.output<typeof quotationInputSchema>['lines'][number];
const iso = (d: Date | null) => (d ? isoFromDate(d) : null);
const rate = (v: { toFixed(dp: number): string }) => new Decimal(v.toFixed(4)).toString();
const audit = (
  tx: Tx,
  actor: PostingActor,
  action: string,
  type: string,
  id: string,
  data: unknown,
) =>
  recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action,
      entityType: type,
      entityId: id,
      metadata: toAuditJson(data),
    },
    actor.meta,
  );

/** Stages a lead moves through before a decision; later stages are never moved backwards automatically. */
const STAGE_ORDER: Record<LeadStatus, number> = Object.fromEntries(
  LEAD_STATUSES.map((s, i) => [s, i]),
) as Record<LeadStatus, number>;

async function assertVerticals(tx: Tx, lines: readonly LineIn[]) {
  const ids = [...new Set(lines.map((l) => l.verticalId))];
  const found = await tx.businessVertical.count({ where: { id: { in: ids }, isActive: true } });
  if (found !== ids.length)
    throw Errors.validation([{ path: 'lines', message: 'Unknown or inactive business line.' }]);
}

async function assertActiveClient(tx: Tx, clientId: string | null, path = 'clientId') {
  if (!clientId) return;
  const c = await tx.client.findUnique({ where: { id: clientId } });
  if (c?.status !== 'ACTIVE')
    throw Errors.validation([{ path, message: 'Choose an active client.' }]);
}

// ── Leads ─────────────────────────────────────────────────────────────────

const leadData = (input: z.output<typeof leadInputSchema>) => ({
  title: input.title,
  companyName: input.companyName,
  contactName: input.contactName,
  email: input.email,
  phone: input.phone,
  source: input.source,
  status: input.status,
  verticalId: input.verticalId,
  estimatedValue: input.estimatedValue,
  expectedCloseDate: input.expectedCloseDate ? dateFromIso(input.expectedCloseDate) : null,
  nextFollowUp: input.nextFollowUp ? dateFromIso(input.nextFollowUp) : null,
  clientId: input.clientId,
  lostReason: input.status === 'LOST' ? input.lostReason : null,
  notes: input.notes,
});

function assertLeadRules(input: z.output<typeof leadInputSchema>) {
  if (input.status === 'LOST' && !input.lostReason)
    throw Errors.validation([{ path: 'lostReason', message: 'Say why the lead was lost.' }]);
}

export async function saveLead(
  tx: Tx,
  id: string | null,
  input: z.output<typeof leadInputSchema>,
  actor: PostingActor,
): Promise<string> {
  assertLeadRules(input);
  await assertActiveClient(tx, input.clientId);
  if (id) {
    if (!(await tx.lead.findUnique({ where: { id } }))) throw Errors.notFound('Lead');
    await tx.lead.update({ where: { id }, data: leadData(input) });
  } else {
    const leadNumber = await nextFormattedNumber(tx, 'LEAD', 'LEAD', businessToday());
    id = (await tx.lead.create({ data: { ...leadData(input), leadNumber } })).id;
  }
  await audit(tx, actor, 'crm.lead_saved', 'lead', id, input);
  return id;
}

export async function addActivity(
  tx: Tx,
  leadId: string,
  input: z.output<typeof leadActivitySchema>,
  actor: PostingActor,
) {
  const lead = await tx.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw Errors.notFound('Lead');
  await tx.leadActivity.create({
    data: {
      leadId,
      type: input.type,
      occurredOn: dateFromIso(input.occurredOn),
      summary: input.summary,
      createdById: actor.userId,
    },
  });
  await tx.lead.update({
    where: { id: leadId },
    data: {
      nextFollowUp: input.nextFollowUp ? dateFromIso(input.nextFollowUp) : null,
      ...(lead.status === 'NEW' ? { status: 'CONTACTED' } : {}),
    },
  });
}

/** Creates a client from the lead's details and links it (nothing is posted). */
export async function convertLead(tx: Tx, leadId: string, actor: PostingActor): Promise<string> {
  const lead = await tx.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw Errors.notFound('Lead');
  if (lead.clientId) return lead.clientId;
  const client = await tx.client.create({
    data: {
      name: lead.companyName,
      contactName: lead.contactName,
      email: lead.email,
      phone: lead.phone,
      notes: `Created from lead ${lead.leadNumber}.`,
    },
  });
  await tx.lead.update({ where: { id: leadId }, data: { clientId: client.id } });
  await audit(tx, actor, 'crm.lead_converted', 'lead', leadId, { clientId: client.id });
  return client.id;
}

function leadDto(
  l: Prisma.LeadGetPayload<{
    include: {
      client: { select: { id: true; name: true } };
      activities: { include: { createdBy: { select: { name: true } } } };
      quotations: { include: { revisions: true } };
    };
  }>,
): LeadDto {
  return {
    id: l.id,
    leadNumber: l.leadNumber,
    title: l.title,
    companyName: l.companyName,
    contactName: l.contactName,
    email: l.email,
    phone: l.phone,
    source: l.source as LeadDto['source'],
    status: l.status,
    verticalId: l.verticalId,
    estimatedValue: l.estimatedValue ? m(l.estimatedValue) : null,
    expectedCloseDate: iso(l.expectedCloseDate),
    nextFollowUp: iso(l.nextFollowUp),
    client: l.client,
    lostReason: l.lostReason,
    notes: l.notes,
    createdAt: l.createdAt.toISOString(),
    activities: l.activities.map((a) => ({
      id: a.id,
      type: a.type,
      occurredOn: isoFromDate(a.occurredOn),
      summary: a.summary,
      by: a.createdBy?.name ?? null,
    })),
    quotations: l.quotations.map((q) => ({
      id: q.id,
      number: q.quotationNumber,
      status: q.status,
      total: m(
        q.revisions.find((r) => r.revisionNo === q.currentRevision)?.total ?? new Decimal(0),
      ),
    })),
  };
}

const leadInclude = {
  client: { select: { id: true, name: true } },
  activities: {
    orderBy: { occurredOn: 'desc' },
    include: { createdBy: { select: { name: true } } },
  },
  quotations: { include: { revisions: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.LeadInclude;

export async function listLeads(
  db: Db,
  q: z.output<typeof leadListQuerySchema>,
): Promise<{ data: LeadDto[]; meta: PaginationMeta }> {
  const where: Prisma.LeadWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.due === 'true'
      ? { nextFollowUp: { lte: dateFromIso(businessToday()) }, status: { notIn: ['WON', 'LOST'] } }
      : {}),
    ...(q.q
      ? {
          OR: [
            { companyName: { contains: q.q } },
            { title: { contains: q.q } },
            { leadNumber: { contains: q.q } },
            { contactName: { contains: q.q } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.lead.count({ where }),
    db.lead.findMany({
      where,
      include: leadInclude,
      orderBy: [{ nextFollowUp: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(leadDto), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function getLead(db: Db, id: string): Promise<LeadDto> {
  const l = await db.lead.findUnique({ where: { id }, include: leadInclude });
  if (!l) throw Errors.notFound('Lead');
  return leadDto(l);
}

/** Forecast figures. They come only from leads and quotations: never from the ledger. */
export async function pipeline(db: Db): Promise<PipelineDto> {
  const today = businessToday();
  const fy = financialYearOf(today);
  const groups = await db.lead.groupBy({
    by: ['status'],
    _count: { _all: true },
    _sum: { estimatedValue: true },
  });
  const val = (s: LeadStatus) => {
    const g = groups.find((x) => x.status === s);
    return new Decimal(g?._sum.estimatedValue ? m(g._sum.estimatedValue) : '0');
  };
  const open = LEAD_STATUSES.filter((s) => s !== 'WON' && s !== 'LOST').reduce(
    (a, s) => a.plus(val(s)),
    new Decimal(0),
  );
  const openQuotes = await db.quotation.findMany({
    where: { status: { in: ['DRAFT', 'SENT'] } },
    include: { revisions: true },
  });
  const quoteTotal = openQuotes.reduce(
    (a, q) =>
      a.plus(
        m(q.revisions.find((r) => r.revisionNo === q.currentRevision)?.total ?? new Decimal(0)),
      ),
    new Decimal(0),
  );
  const won = await db.lead.aggregate({
    where: {
      status: 'WON',
      updatedAt: {
        gte: new Date(`${fy.startDate}T00:00:00+05:30`),
        lte: new Date(`${fy.endDate}T23:59:59.999+05:30`),
      },
    },
    _count: { _all: true },
    _sum: { estimatedValue: true },
  });
  return {
    stages: LEAD_STATUSES.map((s) => ({
      status: s,
      count: groups.find((x) => x.status === s)?._count._all ?? 0,
      estimatedValue: toMoneyString(val(s)),
    })),
    openPipeline: toMoneyString(open),
    openQuotations: { count: openQuotes.length, total: toMoneyString(quoteTotal) },
    wonThisFy: {
      count: won._count._all,
      estimatedValue: won._sum.estimatedValue ? m(won._sum.estimatedValue) : '0.00',
    },
    followUpsDue: await db.lead.count({
      where: { nextFollowUp: { lte: dateFromIso(today) }, status: { notIn: ['WON', 'LOST'] } },
    }),
  };
}

// ── Quotations ────────────────────────────────────────────────────────────

async function lockQuotation(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM quotations WHERE id = ${id} FOR UPDATE`;
  const q = await tx.quotation.findUnique({ where: { id }, include: { lead: true } });
  if (!q) throw Errors.notFound('Quotation');
  return q;
}

async function writeRevision(
  tx: Tx,
  quotationId: string,
  revisionNo: number,
  input: z.output<typeof quotationInputSchema>,
) {
  await assertVerticals(tx, input.lines);
  const { lines, totals } = computeDocument(input.lines);
  await tx.quotationRevision.create({
    data: {
      quotationId,
      revisionNo,
      issueDate: dateFromIso(input.issueDate),
      validUntil: dateFromIso(input.validUntil),
      notes: input.notes,
      terms: input.terms,
      ...totalColumns(totals),
      lines: { create: lines.map((l) => ({ ...lineColumns(l), verticalId: l.verticalId })) },
    },
  });
}

async function moveLead(tx: Tx, leadId: string | null, to: LeadStatus) {
  if (!leadId) return;
  const lead = await tx.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.status === 'WON' || lead.status === 'LOST') return;
  if (to === 'WON' || to === 'LOST' || STAGE_ORDER[to] > STAGE_ORDER[lead.status])
    await tx.lead.update({ where: { id: leadId }, data: { status: to } });
}

export async function createQuotation(
  tx: Tx,
  input: z.output<typeof quotationInputSchema>,
  actor: PostingActor,
): Promise<string> {
  await assertActiveClient(tx, input.clientId);
  let clientId = input.clientId;
  if (input.leadId) {
    const lead = await tx.lead.findUnique({ where: { id: input.leadId } });
    if (!lead) throw Errors.validation([{ path: 'leadId', message: 'Lead not found.' }]);
    clientId ??= lead.clientId;
  }
  const quotationNumber = await nextFormattedNumber(tx, 'QUOTATION', 'QUO', input.issueDate);
  const q = await tx.quotation.create({
    data: { quotationNumber, leadId: input.leadId, clientId },
  });
  await writeRevision(tx, q.id, 1, input);
  await audit(tx, actor, 'crm.quotation_created', 'quotation', q.id, { quotationNumber });
  return q.id;
}

/**
 * Edits a quotation. A DRAFT revision is replaced in place; a SENT quotation keeps its sent revision
 * and gets a new one (back to DRAFT for re-sending). Decided quotations cannot change.
 */
export async function reviseQuotation(
  tx: Tx,
  id: string,
  input: z.output<typeof quotationInputSchema>,
  actor: PostingActor,
): Promise<void> {
  const q = await lockQuotation(tx, id);
  if (q.status !== 'DRAFT' && q.status !== 'SENT')
    throw Errors.businessRule('Accepted, rejected or expired quotations cannot be changed.');
  await assertActiveClient(tx, input.clientId);
  let revisionNo = q.currentRevision;
  if (q.status === 'DRAFT') {
    await tx.quotationRevision.deleteMany({ where: { quotationId: id, revisionNo } });
  } else {
    revisionNo += 1;
  }
  await writeRevision(tx, id, revisionNo, input);
  await tx.quotation.update({
    where: { id },
    data: {
      currentRevision: revisionNo,
      status: 'DRAFT',
      clientId: input.clientId ?? q.clientId,
    },
  });
  await audit(tx, actor, 'crm.quotation_revised', 'quotation', id, { revisionNo });
}

export async function sendQuotation(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const q = await lockQuotation(tx, id);
  if (q.status !== 'DRAFT') throw Errors.conflict('Only a draft quotation can be marked sent.');
  await tx.quotation.update({ where: { id }, data: { status: 'SENT' } });
  await moveLead(tx, q.leadId, 'QUOTATION');
  await audit(tx, actor, 'crm.quotation_sent', 'quotation', id, { revision: q.currentRevision });
}

/** Records the client's decision. Acceptance needs a client and wins the lead; it posts nothing. */
export async function decideQuotation(
  tx: Tx,
  id: string,
  input: z.output<typeof quotationDecisionSchema>,
  actor: PostingActor,
): Promise<void> {
  const q = await lockQuotation(tx, id);
  if (q.status !== 'SENT')
    throw Errors.conflict('Only a sent quotation can be accepted or rejected.');
  let clientId = q.clientId ?? input.clientId ?? q.lead?.clientId ?? null;
  if (input.decision === 'ACCEPTED') {
    if (!clientId)
      throw Errors.validation([
        { path: 'clientId', message: 'Choose the client (or convert the lead) to accept.' },
      ]);
    await assertActiveClient(tx, clientId);
  } else clientId = q.clientId;
  await tx.quotation.update({
    where: { id },
    data: {
      status: input.decision,
      clientId,
      decisionNote: input.note,
      decidedAt: new Date(),
    },
  });
  if (q.leadId) {
    if (input.decision === 'ACCEPTED') {
      await tx.lead.update({ where: { id: q.leadId }, data: { status: 'WON', clientId } });
    } else await moveLead(tx, q.leadId, 'NEGOTIATION');
  }
  await audit(tx, actor, `crm.quotation_${input.decision.toLowerCase()}`, 'quotation', id, input);
}

const lineDto = (l: {
  id: string;
  lineNo: number;
  description: string;
  verticalId: string;
  quantity: { toFixed(dp: number): string };
  unitPrice: { toFixed(dp: number): string };
  discount: { toFixed(dp: number): string };
  taxType: QuotationLineDto['taxType'];
  taxRate: { toFixed(dp: number): string };
  taxable: { toFixed(dp: number): string };
  tax: { toFixed(dp: number): string };
  total: { toFixed(dp: number): string };
}): QuotationLineDto => ({
  id: l.id,
  lineNo: l.lineNo,
  description: l.description,
  verticalId: l.verticalId,
  quantity: new Decimal(l.quantity.toFixed(3)).toString(),
  unitPrice: m(l.unitPrice),
  discount: m(l.discount),
  taxType: l.taxType,
  taxRate: rate(l.taxRate),
  taxable: m(l.taxable),
  tax: m(l.tax),
  total: m(l.total),
});

const quotationInclude = {
  lead: true,
  client: { select: { id: true, name: true } },
  revisions: {
    orderBy: { revisionNo: 'desc' },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  },
  salesOrder: { select: { id: true } },
} satisfies Prisma.QuotationInclude;

function quotationSummary(
  q: Prisma.QuotationGetPayload<{ include: typeof quotationInclude }>,
): QuotationSummaryDto {
  const cur = q.revisions.find((r) => r.revisionNo === q.currentRevision);
  return {
    id: q.id,
    quotationNumber: q.quotationNumber,
    status: q.status,
    party: q.client
      ? { kind: 'client', id: q.client.id, name: q.client.name }
      : { kind: 'lead', id: q.lead?.id ?? '', name: q.lead?.companyName ?? '' },
    currentRevision: q.currentRevision,
    issueDate: cur ? isoFromDate(cur.issueDate) : '',
    validUntil: cur ? isoFromDate(cur.validUntil) : '',
    total: cur ? m(cur.total) : '0.00',
    salesOrderId: q.salesOrder?.id ?? null,
  };
}

export async function listQuotations(
  db: Db,
  q: { page: number; pageSize: number; status?: string | undefined; q?: string | undefined },
): Promise<{ data: QuotationSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.QuotationWhereInput = {
    ...(q.status ? { status: q.status as QuotationSummaryDto['status'] } : {}),
    ...(q.q
      ? {
          OR: [
            { quotationNumber: { contains: q.q } },
            { client: { name: { contains: q.q } } },
            { lead: { companyName: { contains: q.q } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.quotation.count({ where }),
    db.quotation.findMany({
      where,
      include: quotationInclude,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(quotationSummary), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function getQuotation(db: Db, id: string): Promise<QuotationDto> {
  const q = await db.quotation.findUnique({ where: { id }, include: quotationInclude });
  if (!q) throw Errors.notFound('Quotation');
  return {
    ...quotationSummary(q),
    lead: q.lead
      ? { id: q.lead.id, number: q.lead.leadNumber, companyName: q.lead.companyName }
      : null,
    client: q.client,
    decisionNote: q.decisionNote,
    decidedAt: q.decidedAt?.toISOString() ?? null,
    revisions: q.revisions.map((r) => ({
      id: r.id,
      revisionNo: r.revisionNo,
      issueDate: isoFromDate(r.issueDate),
      validUntil: isoFromDate(r.validUntil),
      subtotal: m(r.subtotal),
      discountTotal: m(r.discountTotal),
      taxableTotal: m(r.taxableTotal),
      taxTotal: m(r.taxTotal),
      total: m(r.total),
      notes: r.notes,
      terms: r.terms,
      lines: r.lines.map(lineDto),
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

// ── Sales orders ──────────────────────────────────────────────────────────

async function writeOrder(
  tx: Tx,
  input: z.output<typeof salesOrderInputSchema>,
  quotationId: string | null,
  actor: PostingActor,
): Promise<string> {
  await assertActiveClient(tx, input.clientId);
  await assertVerticals(tx, input.lines);
  const { lines, totals } = computeDocument(input.lines);
  const orderNumber = await nextFormattedNumber(tx, 'SALES_ORDER', 'SO', input.orderDate);
  const o = await tx.salesOrder.create({
    data: {
      orderNumber,
      clientId: input.clientId,
      quotationId,
      orderDate: dateFromIso(input.orderDate),
      customerReference: input.customerReference,
      notes: input.notes,
      ...totalColumns(totals),
      lines: { create: lines.map((l) => ({ ...lineColumns(l), verticalId: l.verticalId })) },
    },
  });
  await audit(tx, actor, 'crm.sales_order_created', 'sales_order', o.id, {
    orderNumber,
    quotationId,
  });
  return o.id;
}

export const createSalesOrder = (
  tx: Tx,
  input: z.output<typeof salesOrderInputSchema>,
  actor: PostingActor,
) => writeOrder(tx, input, null, actor);

/** Turns an accepted quotation's current revision into a sales order (once). */
export async function orderFromQuotation(
  tx: Tx,
  quotationId: string,
  input: { orderDate: string; customerReference: string | null },
  actor: PostingActor,
): Promise<string> {
  const q = await lockQuotation(tx, quotationId);
  if (q.status !== 'ACCEPTED' || !q.clientId)
    throw Errors.businessRule('Only an accepted quotation with a client can become an order.');
  if (await tx.salesOrder.findUnique({ where: { quotationId } }))
    throw Errors.conflict('This quotation already has a sales order.');
  const rev = await tx.quotationRevision.findUniqueOrThrow({
    where: { quotationId_revisionNo: { quotationId, revisionNo: q.currentRevision } },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  return writeOrder(
    tx,
    {
      clientId: q.clientId,
      orderDate: input.orderDate,
      customerReference: input.customerReference,
      notes: `From quotation ${q.quotationNumber} revision ${String(q.currentRevision)}.`,
      lines: rev.lines.map((l) => ({
        description: l.description,
        quantity: new Decimal(l.quantity.toFixed(3)).toString(),
        unitPrice: m(l.unitPrice),
        discount: m(l.discount),
        taxType: l.taxType,
        taxRate: rate(l.taxRate),
        verticalId: l.verticalId,
      })),
    },
    quotationId,
    actor,
  );
}

async function orderInvoices(db: Db | Tx, orderIds: string[]) {
  if (orderIds.length === 0) return [];
  return db.invoice.findMany({
    where: { sourceType: 'SALES_ORDER', sourceId: { in: orderIds } },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Creates a DRAFT invoice from the order's lines for the user to review (part-invoicing is done by
 * editing the draft). Revenue is posted only when that invoice is issued.
 */
export async function invoiceFromOrder(
  tx: Tx,
  orderId: string,
  input: { issueDate: string; dueDate: string },
  actor: PostingActor,
): Promise<string> {
  await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${orderId} FOR UPDATE`;
  const o = await tx.salesOrder.findUnique({
    where: { id: orderId },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!o) throw Errors.notFound('Sales order');
  if (o.status !== 'OPEN') throw Errors.businessRule('Only open orders can be invoiced.');
  const drafts = (await orderInvoices(tx, [orderId])).filter((i) => i.status === 'DRAFT');
  if (drafts.length > 0)
    throw new AppError(
      409,
      'CONFLICT',
      'A draft invoice for this order already exists. Issue or delete it first.',
    );
  const invoiceId = await createInvoiceDraft(
    tx,
    {
      clientId: o.clientId,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      notes: `Sales order ${o.orderNumber}${o.customerReference ? ` · PO ${o.customerReference}` : ''}`,
      terms: null,
      lines: o.lines.map((l) => ({
        description: l.description,
        quantity: new Decimal(l.quantity.toFixed(3)).toString(),
        unitPrice: m(l.unitPrice),
        discount: m(l.discount),
        taxType: l.taxType,
        taxRate: rate(l.taxRate),
        verticalId: l.verticalId,
      })),
    },
    actor,
  );
  await tx.invoice.update({
    where: { id: invoiceId },
    data: { sourceType: 'SALES_ORDER', sourceId: orderId },
  });
  return invoiceId;
}

export async function setOrderStatus(
  tx: Tx,
  orderId: string,
  status: 'OPEN' | 'CLOSED' | 'CANCELLED',
  actor: PostingActor,
): Promise<void> {
  const o = await tx.salesOrder.findUnique({ where: { id: orderId } });
  if (!o) throw Errors.notFound('Sales order');
  if (status === 'CANCELLED') {
    const issued = (await orderInvoices(tx, [orderId])).filter(
      (i) => i.status !== 'DRAFT' && i.status !== 'VOID',
    );
    if (issued.length > 0)
      throw Errors.businessRule(
        'An order with issued invoices cannot be cancelled. Close it instead.',
      );
  }
  await tx.salesOrder.update({ where: { id: orderId }, data: { status } });
  await audit(tx, actor, 'crm.sales_order_status', 'sales_order', orderId, {
    from: o.status,
    to: status,
  });
}

type OrderRow = Prisma.SalesOrderGetPayload<{
  include: {
    client: { select: { id: true; name: true } };
    quotation: { select: { quotationNumber: true } };
  };
}>;

function orderSummary(
  o: OrderRow,
  invoices: Awaited<ReturnType<typeof orderInvoices>>,
): SalesOrderSummaryDto {
  const f = invoiceFigures(invoices.filter((i) => i.sourceId === o.id));
  const remaining = new Decimal(m(o.taxableTotal)).minus(f.taxable);
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    client: o.client,
    orderDate: isoFromDate(o.orderDate),
    status: o.status,
    quotationNumber: o.quotation?.quotationNumber ?? null,
    total: m(o.total),
    taxableTotal: m(o.taxableTotal),
    invoicedTaxable: f.taxable,
    invoiced: f.invoiced,
    collected: f.collected,
    outstanding: f.outstanding,
    remainingToInvoice: toMoneyString(Decimal.max(remaining, new Decimal(0))),
  };
}

const orderInclude = {
  client: { select: { id: true, name: true } },
  quotation: { select: { quotationNumber: true } },
} satisfies Prisma.SalesOrderInclude;

export async function listSalesOrders(
  db: Db,
  q: { page: number; pageSize: number; status?: string | undefined; q?: string | undefined },
): Promise<{ data: SalesOrderSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.SalesOrderWhereInput = {
    ...(q.status ? { status: q.status as SalesOrderSummaryDto['status'] } : {}),
    ...(q.q
      ? { OR: [{ orderNumber: { contains: q.q } }, { client: { name: { contains: q.q } } }] }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.salesOrder.count({ where }),
    db.salesOrder.findMany({
      where,
      include: orderInclude,
      orderBy: { orderNumber: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const invoices = await orderInvoices(
    db,
    rows.map((r) => r.id),
  );
  return {
    data: rows.map((o) => orderSummary(o, invoices)),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

export async function getSalesOrder(db: Db, id: string): Promise<SalesOrderDto> {
  const o = await db.salesOrder.findUnique({
    where: { id },
    include: { ...orderInclude, lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!o) throw Errors.notFound('Sales order');
  const invoices = await orderInvoices(db, [id]);
  return {
    ...orderSummary(o, invoices),
    customerReference: o.customerReference,
    notes: o.notes,
    quotationId: o.quotationId,
    lines: o.lines.map(lineDto),
    invoices: invoices.map((i) => ({
      id: i.id,
      number: i.invoiceNumber,
      status: i.status,
      total: m(i.total),
      paid: m(i.amountPaid),
    })),
  };
}
