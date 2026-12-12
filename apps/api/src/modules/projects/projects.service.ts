import {
  Decimal,
  businessToday,
  toMoneyString,
  type CostCategory,
  type MilestoneDto,
  type PaginationMeta,
  type ProjectDto,
  type ProjectFiguresDto,
  type ProjectSummaryDto,
  type ProjectTypeDto,
  type milestoneInputSchema,
  type projectInputSchema,
  type projectListQuerySchema,
  type revenueAdjustmentSchema,
  type teamMemberInputSchema,
} from '@businessos/shared';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { costTotals, listAllocations } from '../costs/costs.service.js';
import { m } from '../documents/document-lines.js';
import { postEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';
import { invoiceFigures, issueModuleInvoice } from '../sales/module-invoice.js';

type ProjectInput = z.output<typeof projectInputSchema>;
const rate = (v: { toFixed(dp: number): string }) => new Decimal(v.toFixed(4)).toString();
const iso = (d: Date | null) => (d ? isoFromDate(d) : null);
const audit = (
  tx: Tx,
  actor: PostingActor,
  action: string,
  entityId: string,
  extra: { before?: unknown; after?: unknown; metadata?: unknown } = {},
) =>
  recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action,
      entityType: 'project',
      entityId,
      ...(extra.before !== undefined ? { before: toAuditJson(extra.before) } : {}),
      ...(extra.after !== undefined ? { after: toAuditJson(extra.after) } : {}),
      ...(extra.metadata !== undefined ? { metadata: toAuditJson(extra.metadata) } : {}),
    },
    actor.meta,
  );

// ── Types ─────────────────────────────────────────────────────────────────

export async function listProjectTypes(db: Db): Promise<ProjectTypeDto[]> {
  const rows = await db.projectType.findMany({
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: { _count: { select: { projects: true } } },
  });
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    isActive: t.isActive,
    projectCount: t._count.projects,
  }));
}

export async function saveProjectType(
  tx: Tx,
  id: string | null,
  input: { name: string; isActive: boolean },
  actor: PostingActor,
): Promise<string> {
  const row = id
    ? await tx.projectType.update({ where: { id }, data: input })
    : await tx.projectType.create({ data: input });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: id ? 'project.type_updated' : 'project.type_created',
      entityType: 'project_type',
      entityId: row.id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return row.id;
}

// ── Projects ──────────────────────────────────────────────────────────────

async function assertRefs(tx: Tx, input: ProjectInput): Promise<void> {
  const client = await tx.client.findUnique({ where: { id: input.clientId } });
  if (client?.status !== 'ACTIVE')
    throw Errors.validation([{ path: 'clientId', message: 'Choose an active client.' }]);
  const type = await tx.projectType.findUnique({ where: { id: input.typeId } });
  if (!type) throw Errors.validation([{ path: 'typeId', message: 'Project type not found.' }]);
}

const projectData = (input: ProjectInput) => ({
  clientId: input.clientId,
  typeId: input.typeId,
  name: input.name,
  scope: input.scope,
  location: input.location,
  contractValue: input.contractValue,
  estimatedCost: input.estimatedCost,
  taxType: input.taxType,
  taxRate: input.taxType === 'NONE' ? '0' : input.taxRate,
  startDate: input.startDate ? dateFromIso(input.startDate) : null,
  endDate: input.endDate ? dateFromIso(input.endDate) : null,
  status: input.status,
  notes: input.notes,
});

export async function createProject(
  tx: Tx,
  input: ProjectInput,
  actor: PostingActor,
): Promise<string> {
  await assertRefs(tx, input);
  const projectNumber = await nextFormattedNumber(tx, 'PROJECT', 'PRJ', businessToday());
  const p = await tx.project.create({ data: { ...projectData(input), projectNumber } });
  await audit(tx, actor, 'project.created', p.id, { after: { ...input, projectNumber } });
  return p.id;
}

async function lockProject(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id} FOR UPDATE`;
  const p = await tx.project.findUnique({ where: { id }, include: { milestones: true } });
  if (!p) throw Errors.notFound('Project');
  return p;
}

const milestoneTotal = (ms: { amount: { toFixed(dp: number): string } }[]) =>
  ms.reduce((a, x) => a.plus(m(x.amount)), new Decimal(0));

export async function updateProject(
  tx: Tx,
  id: string,
  input: ProjectInput,
  actor: PostingActor,
): Promise<void> {
  const p = await lockProject(tx, id);
  await assertRefs(tx, input);
  const invoiced = p.milestones.some((x) => x.invoiceId);
  if (
    invoiced &&
    (p.clientId !== input.clientId ||
      p.taxType !== input.taxType ||
      rate(p.taxRate) !== new Decimal(input.taxType === 'NONE' ? '0' : input.taxRate).toString())
  )
    throw Errors.businessRule('The client and GST cannot change after a milestone is invoiced.');
  if (milestoneTotal(p.milestones).gt(input.contractValue))
    throw Errors.validation([
      {
        path: 'contractValue',
        message: `Milestones already total ${toMoneyString(milestoneTotal(p.milestones))}.`,
      },
    ]);
  await tx.project.update({ where: { id }, data: projectData(input) });
  await audit(tx, actor, 'project.updated', id, { before: p, after: input });
}

// ── Milestones ────────────────────────────────────────────────────────────

export async function saveMilestone(
  tx: Tx,
  projectId: string,
  milestoneId: string | null,
  input: z.output<typeof milestoneInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const p = await lockProject(tx, projectId);
  if (p.status === 'CANCELLED') throw Errors.businessRule('The project is cancelled.');
  const others = p.milestones.filter((x) => x.id !== milestoneId);
  const total = milestoneTotal(others).plus(input.amount);
  if (total.gt(m(p.contractValue)))
    throw Errors.validation([
      {
        path: 'amount',
        message: `Milestones would total ${toMoneyString(total)}, more than the contract value ${m(p.contractValue)}.`,
      },
    ]);
  let id = milestoneId;
  if (milestoneId) {
    const ms = p.milestones.find((x) => x.id === milestoneId);
    if (!ms) throw Errors.notFound('Milestone');
    if (ms.invoiceId) throw Errors.businessRule('An invoiced milestone cannot be changed.');
    await tx.projectMilestone.update({
      where: { id: milestoneId },
      data: {
        name: input.name,
        dueDate: input.dueDate ? dateFromIso(input.dueDate) : null,
        amount: input.amount,
      },
    });
  } else {
    const seq = Math.max(0, ...p.milestones.map((x) => x.seq)) + 1;
    id = (
      await tx.projectMilestone.create({
        data: {
          projectId,
          seq,
          name: input.name,
          dueDate: input.dueDate ? dateFromIso(input.dueDate) : null,
          amount: input.amount,
        },
      })
    ).id;
  }
  await audit(
    tx,
    actor,
    milestoneId ? 'project.milestone_updated' : 'project.milestone_added',
    projectId,
    {
      after: input,
    },
  );
  return id ?? '';
}

export async function deleteMilestone(tx: Tx, projectId: string, id: string, actor: PostingActor) {
  const p = await lockProject(tx, projectId);
  const ms = p.milestones.find((x) => x.id === id);
  if (!ms) throw Errors.notFound('Milestone');
  if (ms.invoiceId) throw Errors.businessRule('An invoiced milestone cannot be removed.');
  await tx.projectMilestone.delete({ where: { id } });
  await audit(tx, actor, 'project.milestone_removed', projectId, { metadata: { name: ms.name } });
}

export async function completeMilestone(
  tx: Tx,
  projectId: string,
  id: string,
  completedOn: string | null,
  actor: PostingActor,
) {
  const p = await lockProject(tx, projectId);
  const ms = p.milestones.find((x) => x.id === id);
  if (!ms) throw Errors.notFound('Milestone');
  await tx.projectMilestone.update({
    where: { id },
    data: { completedOn: completedOn ? dateFromIso(completedOn) : null },
  });
  await audit(tx, actor, 'project.milestone_completed', projectId, {
    metadata: { milestone: ms.name, completedOn },
  });
}

/** Invoices a milestone once (INDUSTRIAL business line). Revenue is posted by the invoice only. */
export async function invoiceMilestone(
  tx: Tx,
  projectId: string,
  id: string,
  input: { issueDate: string; dueDate: string },
  actor: PostingActor,
): Promise<string> {
  const p = await lockProject(tx, projectId);
  const ms = p.milestones.find((x) => x.id === id);
  if (!ms) throw Errors.notFound('Milestone');
  if (ms.invoiceId) throw Errors.conflict('This milestone has already been invoiced.');
  if (p.status === 'CANCELLED') throw Errors.businessRule('The project is cancelled.');
  const invoiceId = await issueModuleInvoice(
    tx,
    {
      clientId: p.clientId,
      issueDate: input.issueDate,
      dueDate: input.dueDate,
      vertical: 'INDUSTRIAL',
      description: `${p.name} (${p.projectNumber}) · Milestone ${String(ms.seq)}: ${ms.name}`,
      amount: m(ms.amount),
      taxType: p.taxType,
      taxRate: rate(p.taxRate),
      sourceType: 'PROJECT_MILESTONE',
      sourceId: ms.id,
      notes: `Project ${p.projectNumber}`,
    },
    actor,
  );
  await tx.projectMilestone.update({ where: { id }, data: { invoiceId } });
  await audit(tx, actor, 'project.milestone_invoiced', projectId, {
    metadata: { milestone: ms.name, invoiceId },
  });
  return invoiceId;
}

// ── Team ──────────────────────────────────────────────────────────────────

export async function saveTeamMember(
  tx: Tx,
  projectId: string,
  memberId: string | null,
  input: z.output<typeof teamMemberInputSchema>,
  actor: PostingActor,
) {
  await lockProject(tx, projectId);
  const data = {
    memberName: input.memberName,
    role: input.role,
    allocationPercent: input.allocationPercent,
    fromDate: input.fromDate ? dateFromIso(input.fromDate) : null,
    toDate: input.toDate ? dateFromIso(input.toDate) : null,
  };
  if (memberId) {
    const row = await tx.projectTeamMember.findUnique({ where: { id: memberId } });
    if (row?.projectId !== projectId) throw Errors.notFound('Team member');
    await tx.projectTeamMember.update({ where: { id: memberId }, data });
  } else await tx.projectTeamMember.create({ data: { ...data, projectId } });
  await audit(tx, actor, 'project.team_updated', projectId, { after: input });
}

export async function deleteTeamMember(tx: Tx, projectId: string, id: string, actor: PostingActor) {
  const row = await tx.projectTeamMember.findUnique({ where: { id } });
  if (row?.projectId !== projectId) throw Errors.notFound('Team member');
  await tx.projectTeamMember.delete({ where: { id } });
  await audit(tx, actor, 'project.team_removed', projectId, { metadata: { name: row.memberName } });
}

// ── Revenue recognition adjustments ───────────────────────────────────────

/**
 * Accountant-reviewed adjustment (ACCOUNTING_RULES.md §7, industrial projects):
 * DEFER moves invoiced revenue to Deferred Revenue (Dr INDUSTRIAL revenue · Cr Deferred Revenue);
 * RELEASE recognises it again (Dr Deferred Revenue · Cr INDUSTRIAL revenue).
 * Limits keep the project consistent: deferred ≤ invoiced (before GST), release ≤ deferred.
 */
export async function postRevenueAdjustment(
  tx: Tx,
  projectId: string,
  input: z.output<typeof revenueAdjustmentSchema>,
  actor: PostingActor,
): Promise<string> {
  const p = await lockProject(tx, projectId);
  const figures = await projectFigures(tx, [p]);
  const f = figures.get(p.id);
  if (!f) throw Errors.notFound('Project');
  const amount = new Decimal(input.amount);
  if (input.type === 'DEFER' && amount.gt(f.recognized))
    throw Errors.validation([
      { path: 'amount', message: `At most ${f.recognized} is recognised and can be deferred.` },
    ]);
  if (input.type === 'RELEASE' && amount.gt(f.deferred))
    throw Errors.validation([
      { path: 'amount', message: `Only ${f.deferred} is deferred on this project.` },
    ]);
  const vertical = await tx.businessVertical.findUniqueOrThrow({ where: { key: 'INDUSTRIAL' } });
  const deferredAccount = await accountForRole(tx, 'DEFERRED_REVENUE');
  const money = toMoneyString(amount);
  const id = uuidv7();
  const entry = await postEntry(
    tx,
    {
      entryDate: input.date,
      description:
        `${input.type === 'DEFER' ? 'Defer' : 'Recognise'} revenue · ${p.projectNumber} · ${input.reason}`.slice(
          0,
          255,
        ),
      sourceType: 'PROJECT_REVENUE_ADJUSTMENT',
      sourceId: id,
      postingEvent: input.type,
      lines:
        input.type === 'DEFER'
          ? [
              {
                accountId: vertical.revenueAccountId,
                debit: money,
                credit: '0',
                verticalId: vertical.id,
              },
              { accountId: deferredAccount, debit: '0', credit: money },
            ]
          : [
              { accountId: deferredAccount, debit: money, credit: '0' },
              {
                accountId: vertical.revenueAccountId,
                debit: '0',
                credit: money,
                verticalId: vertical.id,
              },
            ],
    },
    actor,
  );
  await tx.projectRevenueAdjustment.create({
    data: {
      id,
      projectId,
      type: input.type,
      adjustmentDate: dateFromIso(input.date),
      amount: money,
      reason: input.reason,
      journalEntryId: entry.id,
      createdById: actor.userId,
    },
  });
  await audit(tx, actor, 'project.revenue_adjusted', projectId, {
    metadata: { ...input, entryNumber: entry.entryNumber },
  });
  return id;
}

// ── Figures ───────────────────────────────────────────────────────────────

interface ProjectForFigures {
  id: string;
  contractValue: { toFixed(dp: number): string };
  estimatedCost: { toFixed(dp: number): string } | null;
}

/** All money figures per project, from invoices, receipts, adjustments and allocations. */
export async function projectFigures(
  db: Db | Tx,
  projects: ProjectForFigures[],
): Promise<Map<string, ProjectFiguresDto>> {
  const ids = projects.map((p) => p.id);
  const milestones = await db.projectMilestone.findMany({
    where: { projectId: { in: ids } },
    include: { invoice: true },
  });
  const adjustments = await db.projectRevenueAdjustment.findMany({
    where: { projectId: { in: ids } },
  });
  const costs = await costTotals(db, 'PROJECT', ids);
  const out = new Map<string, ProjectFiguresDto>();
  for (const p of projects) {
    const ms = milestones.filter((x) => x.projectId === p.id);
    const inv = invoiceFigures(ms.map((x) => x.invoice));
    const deferred = adjustments
      .filter((a) => a.projectId === p.id)
      .reduce(
        (acc, a) => (a.type === 'DEFER' ? acc.plus(m(a.amount)) : acc.minus(m(a.amount))),
        new Decimal(0),
      );
    const recognized = new Decimal(inv.taxable).minus(deferred);
    const cost = costs.get(p.id) ?? new Decimal(0);
    const margin = recognized.minus(cost);
    out.set(p.id, {
      contractValue: m(p.contractValue),
      invoiced: inv.invoiced,
      invoicedTaxable: inv.taxable,
      collected: inv.collected,
      outstanding: inv.outstanding,
      deferred: toMoneyString(deferred),
      recognized: toMoneyString(recognized),
      estimatedCost: p.estimatedCost ? m(p.estimatedCost) : null,
      actualCost: toMoneyString(cost),
      margin: toMoneyString(margin),
      marginPercent: recognized.isZero()
        ? null
        : margin.dividedBy(recognized).times(100).toDecimalPlaces(1).toFixed(1),
      unscheduled: toMoneyString(new Decimal(m(p.contractValue)).minus(milestoneTotal(ms))),
    });
  }
  return out;
}

function figuresOf(map: Map<string, ProjectFiguresDto>, id: string): ProjectFiguresDto {
  const f = map.get(id);
  if (!f) throw Errors.notFound('Project');
  return f;
}

const summaryInclude = {
  client: { select: { id: true, name: true } },
  type: { select: { id: true, name: true } },
} satisfies Prisma.ProjectInclude;

export async function listProjects(
  db: Db,
  q: z.output<typeof projectListQuerySchema>,
): Promise<{ data: ProjectSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.ProjectWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.clientId ? { clientId: q.clientId } : {}),
    ...(q.q
      ? {
          OR: [
            { name: { contains: q.q } },
            { projectNumber: { contains: q.q } },
            { client: { name: { contains: q.q } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.project.count({ where }),
    db.project.findMany({
      where,
      include: summaryInclude,
      orderBy: { projectNumber: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const figures = await projectFigures(db, rows);
  return {
    data: rows.map((p) => ({
      id: p.id,
      projectNumber: p.projectNumber,
      name: p.name,
      client: p.client,
      type: p.type,
      status: p.status,
      startDate: iso(p.startDate),
      endDate: iso(p.endDate),
      figures: figuresOf(figures, p.id),
    })),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

export async function getProject(db: Db, id: string): Promise<ProjectDto> {
  const p = await db.project.findUnique({
    where: { id },
    include: {
      ...summaryInclude,
      milestones: { orderBy: { seq: 'asc' }, include: { invoice: true } },
      team: { orderBy: { createdAt: 'asc' } },
      adjustments: {
        orderBy: { createdAt: 'desc' },
        include: { createdBy: { select: { name: true } } },
      },
    },
  });
  if (!p) throw Errors.notFound('Project');
  const figures = figuresOf(await projectFigures(db, [p]), p.id);
  const costs = await listAllocations(db, 'PROJECT', p.id);
  const byCat = new Map<CostCategory, Decimal>();
  for (const c of costs)
    byCat.set(c.category, (byCat.get(c.category) ?? new Decimal(0)).plus(c.amount));
  const entries = await db.journalEntry.findMany({
    where: { id: { in: p.adjustments.map((a) => a.journalEntryId) } },
    select: { id: true, entryNumber: true },
  });
  const milestones: MilestoneDto[] = p.milestones.map((x) => ({
    id: x.id,
    seq: x.seq,
    name: x.name,
    dueDate: iso(x.dueDate),
    amount: m(x.amount),
    completedOn: iso(x.completedOn),
    invoice: x.invoice
      ? {
          id: x.invoice.id,
          number: x.invoice.invoiceNumber,
          status: x.invoice.status,
          total: m(x.invoice.total),
          paid: m(x.invoice.amountPaid),
        }
      : null,
  }));
  return {
    id: p.id,
    projectNumber: p.projectNumber,
    name: p.name,
    client: p.client,
    type: p.type,
    status: p.status,
    startDate: iso(p.startDate),
    endDate: iso(p.endDate),
    figures,
    scope: p.scope,
    location: p.location,
    taxType: p.taxType,
    taxRate: rate(p.taxRate),
    notes: p.notes,
    milestones,
    team: p.team.map((t) => ({
      id: t.id,
      memberName: t.memberName,
      role: t.role,
      allocationPercent: t.allocationPercent,
      fromDate: iso(t.fromDate),
      toDate: iso(t.toDate),
    })),
    costs,
    costByCategory: [...byCat].map(([category, amount]) => ({
      category,
      amount: toMoneyString(amount),
    })),
    adjustments: p.adjustments.map((a) => ({
      id: a.id,
      type: a.type === 'RELEASE' ? 'RELEASE' : 'DEFER',
      date: isoFromDate(a.adjustmentDate),
      amount: m(a.amount),
      reason: a.reason,
      entryNumber: entries.find((e) => e.id === a.journalEntryId)?.entryNumber ?? '',
      createdBy: a.createdBy?.name ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}
