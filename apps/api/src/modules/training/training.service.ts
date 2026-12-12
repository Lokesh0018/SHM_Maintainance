import {
  Decimal,
  cycleTotal,
  toMoneyString,
  type BatchDto,
  type BatchFiguresDto,
  type BatchSummaryDto,
  type EnrollmentDto,
  type InstitutionDto,
  type PaginationMeta,
  type batchInputSchema,
  type batchListQuerySchema,
  type courseInputSchema,
  type enrollmentInputSchema,
  type installmentPlanSchema,
  type institutionInputSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma, TaxType } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { costTotals, listAllocations } from '../costs/costs.service.js';
import { m } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { invoiceFigures, issueModuleInvoice } from '../sales/module-invoice.js';

const rate = (v: { toString(): string }) => new Decimal(v.toString()).toString();
const iso = (d: Date | null) => (d ? isoFromDate(d) : null);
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

// ── Institutions and courses ─────────────────────────────────────────────

export async function listInstitutions(db: Db): Promise<InstitutionDto[]> {
  const rows = await db.trainingInstitution.findMany({
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: { courses: { orderBy: { name: 'asc' } } },
  });
  return rows.map((i) => ({
    id: i.id,
    name: i.name,
    contactName: i.contactName,
    phone: i.phone,
    email: i.email,
    city: i.city,
    isActive: i.isActive,
    courses: i.courses.map((c) => ({
      id: c.id,
      institutionId: c.institutionId,
      name: c.name,
      code: c.code,
      durationHours: c.durationHours,
      fee: m(c.fee),
      taxType: c.taxType,
      taxRate: rate(c.taxRate),
      isActive: c.isActive,
    })),
  }));
}

export async function saveInstitution(
  tx: Tx,
  id: string | null,
  input: z.output<typeof institutionInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const row = id
    ? await tx.trainingInstitution.update({ where: { id }, data: input })
    : await tx.trainingInstitution.create({ data: input });
  await audit(
    tx,
    actor,
    id ? 'training.institution_updated' : 'training.institution_created',
    'training_institution',
    row.id,
    input,
  );
  return row.id;
}

export async function saveCourse(
  tx: Tx,
  id: string | null,
  input: z.output<typeof courseInputSchema>,
  actor: PostingActor,
): Promise<string> {
  if (!(await tx.trainingInstitution.findUnique({ where: { id: input.institutionId } })))
    throw Errors.validation([{ path: 'institutionId', message: 'Institution not found.' }]);
  const data = { ...input, taxRate: input.taxType === 'NONE' ? '0' : input.taxRate };
  const row = id
    ? await tx.course.update({ where: { id }, data })
    : await tx.course.create({ data });
  await audit(
    tx,
    actor,
    id ? 'training.course_updated' : 'training.course_created',
    'course',
    row.id,
    input,
  );
  return row.id;
}

// ── Batches ──────────────────────────────────────────────────────────────

export async function saveBatch(
  tx: Tx,
  id: string | null,
  input: z.output<typeof batchInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const course = await tx.course.findUnique({ where: { id: input.courseId } });
  if (!course) throw Errors.validation([{ path: 'courseId', message: 'Course not found.' }]);
  if (id) {
    const existing = await tx.trainingBatch.findUnique({
      where: { id },
      include: { _count: { select: { enrollments: true } } },
    });
    if (!existing) throw Errors.notFound('Batch');
    if (existing.courseId !== input.courseId && existing._count.enrollments > 0)
      throw Errors.businessRule('The course cannot change once students are enrolled.');
  }
  const data = {
    courseId: input.courseId,
    name: input.name,
    startDate: input.startDate ? dateFromIso(input.startDate) : null,
    endDate: input.endDate ? dateFromIso(input.endDate) : null,
    trainerName: input.trainerName,
    capacity: input.capacity,
    status: input.status,
  };
  const row = id
    ? await tx.trainingBatch.update({ where: { id }, data })
    : await tx.trainingBatch.create({ data });
  await audit(
    tx,
    actor,
    id ? 'training.batch_updated' : 'training.batch_created',
    'training_batch',
    row.id,
    input,
  );
  return row.id;
}

async function lockBatch(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM training_batches WHERE id = ${id} FOR UPDATE`;
  const b = await tx.trainingBatch.findUnique({ where: { id }, include: { course: true } });
  if (!b) throw Errors.notFound('Batch');
  return b;
}

/** Installments must add up to the agreed fee exactly (amounts before GST). */
function assertSchedule(
  plan: z.output<typeof installmentPlanSchema>[],
  expected: Decimal,
  path = 'installments',
) {
  const sum = plan.reduce((a, i) => a.plus(i.amount), new Decimal(0));
  if (!sum.eq(expected))
    throw Errors.validation([
      {
        path,
        message: `Installments add up to ${toMoneyString(sum)}; they must equal ${toMoneyString(expected)}.`,
      },
    ]);
}

/**
 * Enrols a student (creating the student and their individual billing client when new). Nothing
 * is posted until an installment is invoiced.
 */
export async function enroll(
  tx: Tx,
  batchId: string,
  input: z.output<typeof enrollmentInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const b = await lockBatch(tx, batchId);
  if (b.status === 'CANCELLED' || b.status === 'COMPLETED')
    throw Errors.businessRule('Students cannot be enrolled in a completed or cancelled batch.');
  const seats = await tx.enrollment.count({ where: { batchId, status: { not: 'DROPPED' } } });
  if (b.capacity !== null && seats >= b.capacity)
    throw Errors.businessRule(`The batch is full (${String(b.capacity)} seats).`);
  assertSchedule(input.installments, new Decimal(input.fee));

  let studentId = input.studentId;
  if (!studentId) {
    if (!input.student)
      throw Errors.validation([{ path: 'student.name', message: 'Choose or add a student.' }]);
    const client = await tx.client.create({
      data: {
        name: input.student.name,
        clientType: 'INDIVIDUAL',
        email: input.student.email,
        phone: input.student.phone,
        notes: 'Training student (billing record created on enrolment).',
      },
    });
    studentId = (
      await tx.student.create({
        data: {
          name: input.student.name,
          email: input.student.email,
          phone: input.student.phone,
          clientId: client.id,
        },
      })
    ).id;
  } else if (!(await tx.student.findUnique({ where: { id: studentId } }))) {
    throw Errors.validation([{ path: 'studentId', message: 'Student not found.' }]);
  }
  if (await tx.enrollment.findUnique({ where: { batchId_studentId: { batchId, studentId } } }))
    throw Errors.conflict('This student is already enrolled in the batch.');

  const sorted = [...input.installments].sort((a, b2) => a.dueDate.localeCompare(b2.dueDate));
  const enrollment = await tx.enrollment.create({
    data: {
      batchId,
      studentId,
      enrolledOn: dateFromIso(input.enrolledOn),
      fee: input.fee,
      taxType: b.course.taxType,
      taxRate: b.course.taxRate,
      installments: {
        create: sorted.map((i, idx) => ({
          seq: idx + 1,
          dueDate: dateFromIso(i.dueDate),
          amount: i.amount,
        })),
      },
    },
  });
  await audit(tx, actor, 'training.enrolled', 'training_batch', batchId, {
    enrollmentId: enrollment.id,
    studentId,
    fee: input.fee,
    installments: sorted,
  });
  return enrollment.id;
}

async function lockEnrollment(tx: Tx, id: string) {
  const e = await tx.enrollment.findUnique({ where: { id } });
  if (!e) throw Errors.notFound('Enrollment');
  await lockBatch(tx, e.batchId);
  return tx.enrollment.findUniqueOrThrow({
    where: { id },
    include: {
      installments: { orderBy: { seq: 'asc' } },
      student: true,
      batch: { include: { course: true } },
    },
  });
}

/** Replaces the not-yet-invoiced installments; invoiced ones are fixed. */
export async function reschedule(
  tx: Tx,
  enrollmentId: string,
  plan: z.output<typeof installmentPlanSchema>[],
  actor: PostingActor,
): Promise<void> {
  const e = await lockEnrollment(tx, enrollmentId);
  if (e.status === 'DROPPED') throw Errors.businessRule('The student has dropped out.');
  const invoiced = e.installments.filter((i) => i.invoiceId);
  const remaining = new Decimal(m(e.fee)).minus(
    invoiced.reduce((a, i) => a.plus(m(i.amount)), new Decimal(0)),
  );
  if (plan.length === 0 && !remaining.isZero())
    throw Errors.validation([{ path: 'installments', message: 'Add at least one installment.' }]);
  if (plan.length > 0) assertSchedule(plan, remaining);
  await tx.enrollmentInstallment.deleteMany({ where: { enrollmentId, invoiceId: null } });
  const start = Math.max(0, ...e.installments.map((i) => i.seq));
  const sorted = [...plan].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  await tx.enrollmentInstallment.createMany({
    data: sorted.map((i, idx) => ({
      enrollmentId,
      seq: start + idx + 1,
      dueDate: dateFromIso(i.dueDate),
      amount: i.amount,
    })),
  });
  await audit(tx, actor, 'training.rescheduled', 'training_batch', e.batchId, {
    enrollmentId,
    plan: sorted,
  });
}

export async function setEnrollmentStatus(
  tx: Tx,
  enrollmentId: string,
  status: 'ACTIVE' | 'COMPLETED' | 'DROPPED',
  actor: PostingActor,
): Promise<void> {
  const e = await lockEnrollment(tx, enrollmentId);
  await tx.enrollment.update({ where: { id: enrollmentId }, data: { status } });
  await audit(tx, actor, 'training.enrollment_status', 'training_batch', e.batchId, {
    enrollmentId,
    from: e.status,
    to: status,
  });
}

/** Invoices one installment once (TRAINING business line), billed to the student's client record. */
export async function invoiceInstallment(
  tx: Tx,
  installmentId: string,
  issueDate: string,
  actor: PostingActor,
): Promise<string> {
  const inst = await tx.enrollmentInstallment.findUnique({ where: { id: installmentId } });
  if (!inst) throw Errors.notFound('Installment');
  const e = await lockEnrollment(tx, inst.enrollmentId);
  const current = e.installments.find((i) => i.id === installmentId);
  if (!current) throw Errors.notFound('Installment');
  if (current.invoiceId) throw Errors.conflict('This installment has already been invoiced.');
  if (e.status === 'DROPPED') throw Errors.businessRule('The student has dropped out.');
  const due = isoFromDate(current.dueDate);
  const invoiceId = await issueModuleInvoice(
    tx,
    {
      clientId: e.student.clientId,
      issueDate,
      dueDate: due < issueDate ? issueDate : due,
      vertical: 'TRAINING',
      description: `${e.batch.course.name} · ${e.batch.name} · Installment ${String(current.seq)} of ${String(e.installments.length)}`,
      amount: m(current.amount),
      taxType: e.taxType,
      taxRate: rate(e.taxRate),
      sourceType: 'ENROLLMENT_INSTALLMENT',
      sourceId: current.id,
      notes: `Student: ${e.student.name}`,
    },
    actor,
  );
  await tx.enrollmentInstallment.update({ where: { id: installmentId }, data: { invoiceId } });
  await audit(tx, actor, 'training.installment_invoiced', 'training_batch', e.batchId, {
    enrollmentId: e.id,
    installment: current.seq,
    invoiceId,
  });
  return invoiceId;
}

// ── Figures and queries ───────────────────────────────────────────────────

const withTax = (amount: string, taxType: TaxType, taxRate: string) =>
  cycleTotal(amount, taxType, taxRate);

type EnrollmentRow = Prisma.EnrollmentGetPayload<{
  include: { student: true; installments: { include: { invoice: true } } };
}>;

function enrollmentDto(e: EnrollmentRow): EnrollmentDto {
  const tr = rate(e.taxRate);
  const inst = [...e.installments].sort((a, b) => a.seq - b.seq);
  const inv = invoiceFigures(inst.map((i) => i.invoice));
  const pending = inst
    .filter((i) => !i.invoiceId)
    .reduce((a, i) => a.plus(withTax(m(i.amount), e.taxType, tr)), new Decimal(0));
  return {
    id: e.id,
    student: {
      id: e.student.id,
      name: e.student.name,
      email: e.student.email,
      phone: e.student.phone,
      clientId: e.student.clientId,
    },
    enrolledOn: isoFromDate(e.enrolledOn),
    fee: m(e.fee),
    status: e.status,
    installments: inst.map((i) => ({
      id: i.id,
      seq: i.seq,
      dueDate: isoFromDate(i.dueDate),
      amount: m(i.amount),
      invoice: i.invoice
        ? {
            id: i.invoice.id,
            number: i.invoice.invoiceNumber,
            status: i.invoice.status,
            total: m(i.invoice.total),
            paid: m(i.invoice.amountPaid),
          }
        : null,
    })),
    totalWithTax: toMoneyString(
      inst.reduce((a, i) => a.plus(withTax(m(i.amount), e.taxType, tr)), new Decimal(0)),
    ),
    invoiced: inv.invoiced,
    paid: inv.collected,
    outstanding: inv.outstanding,
    notYetInvoiced: e.status === 'DROPPED' ? '0.00' : toMoneyString(pending),
  };
}

function batchFigures(enrollments: EnrollmentRow[], cost: Decimal): BatchFiguresDto {
  const live = enrollments.filter((e) => e.status !== 'DROPPED');
  const inv = invoiceFigures(enrollments.flatMap((e) => e.installments.map((i) => i.invoice)));
  const dtos = enrollments.map(enrollmentDto);
  return {
    enrolled: live.length,
    feesAgreed: toMoneyString(live.reduce((a, e) => a.plus(m(e.fee)), new Decimal(0))),
    revenue: inv.taxable,
    invoiced: inv.invoiced,
    collected: inv.collected,
    outstanding: inv.outstanding,
    notYetInvoiced: toMoneyString(dtos.reduce((a, d) => a.plus(d.notYetInvoiced), new Decimal(0))),
    cost: toMoneyString(cost),
    margin: toMoneyString(new Decimal(inv.taxable).minus(cost)),
  };
}

const batchInclude = {
  course: { include: { institution: true } },
  enrollments: {
    include: { student: true, installments: { include: { invoice: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.TrainingBatchInclude;

function summaryOf(
  b: Prisma.TrainingBatchGetPayload<{ include: typeof batchInclude }>,
  cost: Decimal,
): BatchSummaryDto {
  return {
    id: b.id,
    name: b.name,
    course: { id: b.course.id, name: b.course.name },
    institution: { id: b.course.institution.id, name: b.course.institution.name },
    startDate: iso(b.startDate),
    endDate: iso(b.endDate),
    trainerName: b.trainerName,
    capacity: b.capacity,
    status: b.status,
    figures: batchFigures(b.enrollments, cost),
  };
}

export async function listBatches(
  db: Db,
  q: z.output<typeof batchListQuerySchema>,
): Promise<{ data: BatchSummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.TrainingBatchWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.courseId ? { courseId: q.courseId } : {}),
  };
  const [total, rows] = await Promise.all([
    db.trainingBatch.count({ where }),
    db.trainingBatch.findMany({
      where,
      include: batchInclude,
      orderBy: [{ startDate: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const costs = await costTotals(
    db,
    'BATCH',
    rows.map((r) => r.id),
  );
  return {
    data: rows.map((b) => summaryOf(b, costs.get(b.id) ?? new Decimal(0))),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

export async function getBatch(db: Db, id: string): Promise<BatchDto> {
  const b = await db.trainingBatch.findUnique({ where: { id }, include: batchInclude });
  if (!b) throw Errors.notFound('Batch');
  const cost = (await costTotals(db, 'BATCH', [id])).get(id) ?? new Decimal(0);
  return {
    ...summaryOf(b, cost),
    taxType: b.course.taxType,
    taxRate: rate(b.course.taxRate),
    enrollments: b.enrollments.map(enrollmentDto),
    costs: await listAllocations(db, 'BATCH', id),
  };
}

export async function searchStudents(db: Db, q: string) {
  const rows = await db.student.findMany({
    where: q
      ? { OR: [{ name: { contains: q } }, { phone: { contains: q } }, { email: { contains: q } }] }
      : {},
    orderBy: { name: 'asc' },
    take: 20,
  });
  return rows.map((s) => ({ id: s.id, name: s.name, email: s.email, phone: s.phone }));
}
