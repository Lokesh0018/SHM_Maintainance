import {
  Decimal,
  addDays,
  addMonths,
  businessToday,
  salaryFigures,
  toMoneyString,
  type EmployeeDto,
  type EmployeeSummaryDto,
  type PayrollMonthDto,
  type SalaryRecordDto,
  type advanceInputSchema,
  type employeeInputSchema,
  type salaryPaymentSchema,
  type salaryRecordInputSchema,
  type salaryStructureSchema,
} from '@businessos/shared';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { ledgerBalances } from '../banking/banking.service.js';
import { m } from '../documents/document-lines.js';
import { postEntry, reverseEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';
import { nextDocumentNumber, nextFormattedNumber } from '../ledger/sequence.service.js';

const d = (v: { toFixed(dp: number): string } | null | undefined) => new Decimal(v ? m(v) : '0');
const iso = (x: Date | null) => (x ? isoFromDate(x) : null);
const monthStart = (month: string) => `${month}-01`;
const monthEnd = (month: string) => addDays(addMonths(monthStart(month), 1), -1);
const audit = (tx: Tx, actor: PostingActor, action: string, employeeId: string, data: unknown) =>
  recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action,
      entityType: 'employee',
      entityId: employeeId,
      metadata: toAuditJson(data),
    },
    actor.meta,
  );

async function lockEmployee(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM employees WHERE id = ${id} FOR UPDATE`;
  const e = await tx.employee.findUnique({ where: { id } });
  if (!e) throw Errors.notFound('Employee');
  return e;
}

async function activeBank(tx: Tx, id: string) {
  const bank = await tx.bankAccount.findUnique({ where: { id }, include: { account: true } });
  if (!bank?.isActive || !bank.account.isActive || bank.kind === 'GATEWAY')
    throw Errors.validation([
      { path: 'bankAccountId', message: 'Choose an active bank or cash account.' },
    ]);
  return bank;
}

// ── Employees and structures ──────────────────────────────────────────────

export async function saveEmployee(
  tx: Tx,
  id: string | null,
  input: z.output<typeof employeeInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const data = {
    name: input.name,
    designation: input.designation,
    department: input.department,
    email: input.email,
    phone: input.phone,
    joiningDate: dateFromIso(input.joiningDate),
    exitDate: input.exitDate ? dateFromIso(input.exitDate) : null,
    status: input.status,
    notes: input.notes,
  };
  if (id) {
    await lockEmployee(tx, id);
    await tx.employee.update({ where: { id }, data });
  } else {
    // One running sequence for employee codes (EMP-0001…), independent of the financial year.
    const { value } = await nextDocumentNumber(tx, 'EMPLOYEE', '2000-04-01');
    id = (
      await tx.employee.create({
        data: { ...data, employeeCode: `EMP-${String(value).padStart(4, '0')}` },
      })
    ).id;
  }
  await audit(tx, actor, 'hr.employee_saved', id, input);
  return id;
}

export async function addSalaryStructure(
  tx: Tx,
  employeeId: string,
  input: z.output<typeof salaryStructureSchema>,
  actor: PostingActor,
): Promise<void> {
  await lockEmployee(tx, employeeId);
  if (new Decimal(input.basic).plus(input.allowances).isZero())
    throw Errors.validation([
      { path: 'basic', message: 'The monthly salary must be more than 0.' },
    ]);
  await tx.salaryStructure.create({
    data: {
      employeeId,
      effectiveFrom: dateFromIso(input.effectiveFrom),
      basic: input.basic,
      allowances: input.allowances,
      notes: input.notes,
    },
  });
  await audit(tx, actor, 'hr.salary_structure_added', employeeId, input);
}

/** Monthly gross from the structure in force on the last day of the month. */
async function grossFor(db: Db | Tx, employeeId: string, month: string): Promise<Decimal | null> {
  const s = await db.salaryStructure.findFirst({
    where: { employeeId, effectiveFrom: { lte: dateFromIso(monthEnd(month)) } },
    orderBy: { effectiveFrom: 'desc' },
  });
  return s ? d(s.basic).plus(d(s.allowances)) : null;
}

// ── Balances ──────────────────────────────────────────────────────────────

/** Outstanding advance = advances paid − recoveries in accrued salaries (posted items only). */
export async function advanceBalance(db: Db | Tx, employeeId: string): Promise<Decimal> {
  const adv = await db.employeeAdvance.aggregate({
    where: { employeeId, status: 'POSTED' },
    _sum: { amount: true },
  });
  const rec = await db.salaryRecord.aggregate({
    where: { employeeId, status: 'ACCRUED' },
    _sum: { advanceRecovery: true },
  });
  return d(adv._sum.amount).minus(d(rec._sum.advanceRecovery));
}

async function payableBalance(db: Db | Tx, employeeId: string): Promise<Decimal> {
  const r = await db.salaryRecord.aggregate({
    where: { employeeId, status: 'ACCRUED' },
    _sum: { net: true, paid: true },
  });
  return d(r._sum.net).minus(d(r._sum.paid));
}

// ── Salary records ────────────────────────────────────────────────────────

/** Creates DRAFT records for active employees with a salary structure and no record yet. */
export async function runPayroll(
  tx: Tx,
  month: string,
  actor: PostingActor,
): Promise<{ created: number; missingStructure: string[] }> {
  if (monthStart(month) > businessToday())
    throw Errors.validation([
      { path: 'month', message: 'Payroll can be prepared from the first of the month.' },
    ]);
  const employees = await tx.employee.findMany({
    where: {
      joiningDate: { lte: dateFromIso(monthEnd(month)) },
      OR: [{ exitDate: null }, { exitDate: { gte: dateFromIso(monthStart(month)) } }],
    },
  });
  let created = 0;
  const missing: string[] = [];
  for (const e of employees) {
    await lockEmployee(tx, e.id);
    const existing = await tx.salaryRecord.findUnique({
      where: { employeeId_activeMonth: { employeeId: e.id, activeMonth: month } },
    });
    if (existing) continue;
    const gross = await grossFor(tx, e.id, month);
    if (!gross) {
      missing.push(e.name);
      continue;
    }
    const f = salaryFigures({
      gross: toMoneyString(gross),
      incentives: '0',
      unpaidLeave: '0',
      tds: '0',
      advanceRecovery: '0',
    });
    await tx.salaryRecord.create({
      data: {
        employeeId: e.id,
        month,
        activeMonth: month,
        gross: toMoneyString(gross),
        expense: f.expense,
        net: f.net,
      },
    });
    created++;
  }
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'hr.payroll_prepared',
      entityType: 'payroll',
      entityId: month,
      metadata: { created, missing },
    },
    actor.meta,
  );
  return { created, missingStructure: missing };
}

async function lockRecord(tx: Tx, id: string) {
  const r = await tx.salaryRecord.findUnique({ where: { id } });
  if (!r) throw Errors.notFound('Salary record');
  await lockEmployee(tx, r.employeeId);
  return tx.salaryRecord.findUniqueOrThrow({ where: { id } });
}

function checkAmounts(input: Omit<z.output<typeof salaryRecordInputSchema>, 'notes'>) {
  const f = salaryFigures(input);
  if (new Decimal(f.expense).isNegative())
    throw Errors.validation([
      { path: 'unpaidLeave', message: 'Unpaid leave is more than the salary.' },
    ]);
  if (new Decimal(f.net).isNegative())
    throw Errors.validation([{ path: 'tds', message: 'Deductions are more than the salary.' }]);
  return f;
}

export async function updateSalaryDraft(
  tx: Tx,
  id: string,
  input: z.output<typeof salaryRecordInputSchema>,
  actor: PostingActor,
): Promise<void> {
  const r = await lockRecord(tx, id);
  if (r.status !== 'DRAFT') throw Errors.businessRule('Only draft salary records can be edited.');
  const f = checkAmounts(input);
  const balance = await advanceBalance(tx, r.employeeId);
  if (new Decimal(input.advanceRecovery).gt(balance))
    throw Errors.validation([
      {
        path: 'advanceRecovery',
        message: `Only ${toMoneyString(balance)} of advances is outstanding.`,
      },
    ]);
  await tx.salaryRecord.update({
    where: { id },
    data: { ...input, expense: f.expense, net: f.net },
  });
  await audit(tx, actor, 'hr.salary_draft_updated', r.employeeId, { month: r.month, ...input });
}

export async function deleteSalaryDraft(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const r = await lockRecord(tx, id);
  if (r.status !== 'DRAFT') throw Errors.businessRule('Only draft salary records can be deleted.');
  await tx.salaryRecord.delete({ where: { id } });
  await audit(tx, actor, 'hr.salary_draft_deleted', r.employeeId, { month: r.month });
}

/**
 * Accrues a month's salary on the last day of the month (ACCOUNTING_RULES.md §4.6):
 * Dr Salary expense (gross + incentives − unpaid leave) · Cr Salary Payable (net) ·
 * Cr TDS Payable (TDS withheld) · Cr Employee Advances (recovery). No money moves here.
 */
export async function accrueSalary(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const r = await lockRecord(tx, id);
  if (r.status !== 'DRAFT')
    throw new AppError(409, 'CONFLICT', 'This salary is already accrued or void.');
  const amounts = {
    gross: m(r.gross),
    incentives: m(r.incentives),
    unpaidLeave: m(r.unpaidLeave),
    tds: m(r.tds),
    advanceRecovery: m(r.advanceRecovery),
  };
  const f = checkAmounts(amounts);
  if (new Decimal(f.expense).isZero()) throw Errors.businessRule('There is nothing to accrue.');
  const balance = await advanceBalance(tx, r.employeeId);
  if (d(r.advanceRecovery).gt(balance))
    throw Errors.businessRule(`Only ${toMoneyString(balance)} of advances is outstanding.`);
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: r.employeeId } });
  const entryDate = monthEnd(r.month) > businessToday() ? businessToday() : monthEnd(r.month);
  const lines = [
    {
      accountId: await accountForRole(tx, 'SALARY_EXPENSE'),
      debit: f.expense,
      credit: '0',
      description: `${employee.name} · ${r.month}`,
    },
    ...(new Decimal(f.net).isZero()
      ? []
      : [
          {
            accountId: await accountForRole(tx, 'SALARY_PAYABLE'),
            debit: '0',
            credit: f.net,
            description: employee.name,
          },
        ]),
    ...(d(r.tds).isZero()
      ? []
      : [
          {
            accountId: await accountForRole(tx, 'TDS_PAYABLE'),
            debit: '0',
            credit: amounts.tds,
            description: `TDS · ${employee.name}`,
          },
        ]),
    ...(d(r.advanceRecovery).isZero()
      ? []
      : [
          {
            accountId: await accountForRole(tx, 'EMPLOYEE_ADVANCES'),
            debit: '0',
            credit: amounts.advanceRecovery,
            description: `Advance recovered · ${employee.name}`,
          },
        ]),
  ];
  const entry = await postEntry(
    tx,
    {
      entryDate,
      description: `Salary ${r.month} · ${employee.name} (${employee.employeeCode})`,
      sourceType: 'SALARY_RECORD',
      sourceId: r.id,
      postingEvent: 'SALARY_ACCRUED',
      lines,
    },
    actor,
  );
  await tx.salaryRecord.update({
    where: { id },
    data: {
      status: 'ACCRUED',
      expense: f.expense,
      net: f.net,
      journalEntryId: entry.id,
      accruedAt: new Date(),
    },
  });
  await audit(tx, actor, 'hr.salary_accrued', r.employeeId, {
    month: r.month,
    entryNumber: entry.entryNumber,
    ...f,
  });
}

export async function voidSalary(
  tx: Tx,
  id: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<void> {
  const r = await lockRecord(tx, id);
  if (r.status !== 'ACCRUED' || !r.journalEntryId)
    throw Errors.businessRule('Only an accrued salary can be voided.');
  if (!d(r.paid).isZero()) throw Errors.businessRule('Void the salary payments first.');
  const reversal = await reverseEntry(
    tx,
    r.journalEntryId,
    { reversalDate: input.date, reason: `Salary ${r.month} voided: ${input.reason}` },
    actor,
  );
  await tx.salaryRecord.update({
    where: { id },
    data: { status: 'VOID', activeMonth: null, voidJournalEntryId: reversal.id },
  });
  await audit(tx, actor, 'hr.salary_voided', r.employeeId, {
    month: r.month,
    reason: input.reason,
  });
}

/** Pays accrued salary: Dr Salary Payable · Cr bank. Never more than what is outstanding. */
export async function paySalary(
  tx: Tx,
  id: string,
  input: z.output<typeof salaryPaymentSchema>,
  actor: PostingActor,
): Promise<string> {
  const r = await lockRecord(tx, id);
  if (r.status !== 'ACCRUED') throw Errors.businessRule('Accrue the salary before paying it.');
  const outstanding = d(r.net).minus(d(r.paid));
  if (new Decimal(input.amount).gt(outstanding))
    throw Errors.validation([
      { path: 'amount', message: `Only ${toMoneyString(outstanding)} is payable.` },
    ]);
  const bank = await activeBank(tx, input.bankAccountId);
  const employee = await tx.employee.findUniqueOrThrow({ where: { id: r.employeeId } });
  const paymentId = uuidv7();
  const paymentNumber = await nextFormattedNumber(tx, 'SALARY_PAYMENT', 'SAL', input.date);
  const amount = toMoneyString(new Decimal(input.amount));
  const entry = await postEntry(
    tx,
    {
      entryDate: input.date,
      description: `Salary paid ${paymentNumber} · ${employee.name} · ${r.month}`,
      sourceType: 'SALARY_PAYMENT',
      sourceId: paymentId,
      postingEvent: 'SALARY_PAID',
      lines: [
        {
          accountId: await accountForRole(tx, 'SALARY_PAYABLE'),
          debit: amount,
          credit: '0',
          description: employee.name,
        },
        { accountId: bank.accountId, debit: '0', credit: amount, description: employee.name },
      ],
    },
    actor,
  );
  await tx.salaryPayment.create({
    data: {
      id: paymentId,
      paymentNumber,
      salaryRecordId: id,
      paymentDate: dateFromIso(input.date),
      amount,
      bankAccountId: bank.id,
      reference: input.reference,
      journalEntryId: entry.id,
    },
  });
  await tx.salaryRecord.update({
    where: { id },
    data: { paid: toMoneyString(d(r.paid).plus(amount)) },
  });
  await audit(tx, actor, 'hr.salary_paid', r.employeeId, { month: r.month, paymentNumber, amount });
  return paymentId;
}

export async function voidSalaryPayment(
  tx: Tx,
  paymentId: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<void> {
  const p = await tx.salaryPayment.findUnique({ where: { id: paymentId } });
  if (!p) throw Errors.notFound('Salary payment');
  const r = await lockRecord(tx, p.salaryRecordId);
  const pay = await tx.salaryPayment.findUniqueOrThrow({ where: { id: paymentId } });
  if (pay.status === 'VOID') throw new AppError(409, 'CONFLICT', 'This payment is already void.');
  const reversal = await reverseEntry(
    tx,
    pay.journalEntryId,
    { reversalDate: input.date, reason: `${pay.paymentNumber} voided: ${input.reason}` },
    actor,
  );
  await tx.salaryPayment.update({
    where: { id: paymentId },
    data: { status: 'VOID', voidJournalEntryId: reversal.id, voidedAt: new Date() },
  });
  await tx.salaryRecord.update({
    where: { id: r.id },
    data: { paid: toMoneyString(d(r.paid).minus(m(pay.amount))) },
  });
  await audit(tx, actor, 'hr.salary_payment_voided', r.employeeId, {
    paymentNumber: pay.paymentNumber,
    reason: input.reason,
  });
}

// ── Advances ──────────────────────────────────────────────────────────────

/** Salary advance paid: Dr Employee Advances · Cr bank. Recovered through salary records. */
export async function payAdvance(
  tx: Tx,
  employeeId: string,
  input: z.output<typeof advanceInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const e = await lockEmployee(tx, employeeId);
  if (e.status !== 'ACTIVE')
    throw Errors.businessRule('Advances are only paid to active employees.');
  const bank = await activeBank(tx, input.bankAccountId);
  const id = uuidv7();
  const advanceNumber = await nextFormattedNumber(tx, 'EMPLOYEE_ADVANCE', 'ADV', input.date);
  const amount = toMoneyString(new Decimal(input.amount));
  const entry = await postEntry(
    tx,
    {
      entryDate: input.date,
      description: `Salary advance ${advanceNumber} · ${e.name}`,
      sourceType: 'EMPLOYEE_ADVANCE',
      sourceId: id,
      postingEvent: 'ADVANCE_PAID',
      lines: [
        {
          accountId: await accountForRole(tx, 'EMPLOYEE_ADVANCES'),
          debit: amount,
          credit: '0',
          description: e.name,
        },
        { accountId: bank.accountId, debit: '0', credit: amount, description: e.name },
      ],
    },
    actor,
  );
  await tx.employeeAdvance.create({
    data: {
      id,
      advanceNumber,
      employeeId,
      advanceDate: dateFromIso(input.date),
      amount,
      bankAccountId: bank.id,
      notes: input.notes,
      journalEntryId: entry.id,
    },
  });
  await audit(tx, actor, 'hr.advance_paid', employeeId, { advanceNumber, amount });
  return id;
}

export async function voidAdvance(
  tx: Tx,
  id: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<void> {
  const a = await tx.employeeAdvance.findUnique({ where: { id } });
  if (!a) throw Errors.notFound('Advance');
  await lockEmployee(tx, a.employeeId);
  const adv = await tx.employeeAdvance.findUniqueOrThrow({ where: { id } });
  if (adv.status === 'VOID') throw new AppError(409, 'CONFLICT', 'This advance is already void.');
  if ((await advanceBalance(tx, a.employeeId)).minus(m(adv.amount)).isNegative())
    throw Errors.businessRule(
      'Part of this advance has been recovered from salary. Void those salaries first.',
    );
  const reversal = await reverseEntry(
    tx,
    adv.journalEntryId,
    { reversalDate: input.date, reason: `${adv.advanceNumber} voided: ${input.reason}` },
    actor,
  );
  await tx.employeeAdvance.update({
    where: { id },
    data: { status: 'VOID', voidJournalEntryId: reversal.id, voidedAt: new Date() },
  });
  await audit(tx, actor, 'hr.advance_voided', a.employeeId, {
    advanceNumber: adv.advanceNumber,
    reason: input.reason,
  });
}

// ── Queries ───────────────────────────────────────────────────────────────

const recordInclude = {
  employee: { select: { id: true, name: true, employeeCode: true } },
  payments: {
    orderBy: { paymentDate: 'asc' },
    include: { bankAccount: { include: { account: true } } },
  },
} satisfies Prisma.SalaryRecordInclude;

async function recordDtos(
  db: Db,
  rows: Prisma.SalaryRecordGetPayload<{ include: typeof recordInclude }>[],
): Promise<SalaryRecordDto[]> {
  const entries = await db.journalEntry.findMany({
    where: { id: { in: rows.map((r) => r.journalEntryId).filter((x): x is string => !!x) } },
    select: { id: true, entryNumber: true },
  });
  return rows.map((r) => ({
    id: r.id,
    employee: { id: r.employee.id, name: r.employee.name, code: r.employee.employeeCode },
    month: r.month,
    status: r.status,
    gross: m(r.gross),
    incentives: m(r.incentives),
    unpaidLeave: m(r.unpaidLeave),
    tds: m(r.tds),
    advanceRecovery: m(r.advanceRecovery),
    expense: m(r.expense),
    net: m(r.net),
    paid: m(r.paid),
    outstanding: r.status === 'ACCRUED' ? toMoneyString(d(r.net).minus(d(r.paid))) : '0.00',
    notes: r.notes,
    entryNumber: entries.find((e) => e.id === r.journalEntryId)?.entryNumber ?? null,
    payments: r.payments.map((p) => ({
      id: p.id,
      number: p.paymentNumber,
      date: isoFromDate(p.paymentDate),
      amount: m(p.amount),
      bankAccountName: p.bankAccount.account.name,
      status: p.status,
    })),
  }));
}

export async function payrollMonth(db: Db, month: string): Promise<PayrollMonthDto> {
  const rows = await db.salaryRecord.findMany({
    where: { month },
    include: recordInclude,
    orderBy: [{ status: 'asc' }, { employee: { name: 'asc' } }],
  });
  const records = await recordDtos(db, rows);
  const live = records.filter((r) => r.status === 'ACCRUED');
  const sum = (k: 'expense' | 'net' | 'paid' | 'outstanding') =>
    toMoneyString(live.reduce((a, r) => a.plus(r[k]), new Decimal(0)));
  const employees = await db.employee.findMany({
    where: {
      joiningDate: { lte: dateFromIso(monthEnd(month)) },
      OR: [{ exitDate: null }, { exitDate: { gte: dateFromIso(monthStart(month)) } }],
    },
    orderBy: { name: 'asc' },
  });
  return {
    month,
    records,
    totals: {
      expense: sum('expense'),
      net: sum('net'),
      paid: sum('paid'),
      outstanding: sum('outstanding'),
    },
    missing: employees
      .filter((e) => !records.some((r) => r.employee.id === e.id && r.status !== 'VOID'))
      .map((e) => ({ id: e.id, name: e.name })),
  };
}

async function summaryOf(
  db: Db,
  e: Prisma.EmployeeGetPayload<object>,
): Promise<EmployeeSummaryDto> {
  const gross = await grossFor(db, e.id, businessToday().slice(0, 7));
  return {
    id: e.id,
    code: e.employeeCode,
    name: e.name,
    designation: e.designation,
    department: e.department,
    status: e.status,
    joiningDate: isoFromDate(e.joiningDate),
    monthlyGross: gross ? toMoneyString(gross) : null,
    advanceBalance: toMoneyString(await advanceBalance(db, e.id)),
    salaryPayable: toMoneyString(await payableBalance(db, e.id)),
  };
}

export async function listEmployees(
  db: Db,
  status?: 'ACTIVE' | 'EXITED',
): Promise<EmployeeSummaryDto[]> {
  const rows = await db.employee.findMany({
    where: status ? { status } : {},
    orderBy: [{ status: 'asc' }, { name: 'asc' }],
  });
  return Promise.all(rows.map((e) => summaryOf(db, e)));
}

export async function getEmployee(db: Db, id: string): Promise<EmployeeDto> {
  const e = await db.employee.findUnique({
    where: { id },
    include: {
      structures: { orderBy: { effectiveFrom: 'desc' } },
      advances: {
        orderBy: { advanceDate: 'desc' },
        include: { bankAccount: { include: { account: true } } },
      },
      projects: { include: { project: { select: { id: true, name: true } } } },
    },
  });
  if (!e) throw Errors.notFound('Employee');
  const salaries = await db.salaryRecord.findMany({
    where: { employeeId: id },
    include: recordInclude,
    orderBy: { month: 'desc' },
    take: 36,
  });
  return {
    ...(await summaryOf(db, e)),
    email: e.email,
    phone: e.phone,
    exitDate: iso(e.exitDate),
    notes: e.notes,
    structures: e.structures.map((s) => ({
      id: s.id,
      effectiveFrom: isoFromDate(s.effectiveFrom),
      basic: m(s.basic),
      allowances: m(s.allowances),
      gross: toMoneyString(d(s.basic).plus(d(s.allowances))),
      notes: s.notes,
    })),
    salaries: await recordDtos(db, salaries),
    advances: e.advances.map((a) => ({
      id: a.id,
      number: a.advanceNumber,
      date: isoFromDate(a.advanceDate),
      amount: m(a.amount),
      bankAccountName: a.bankAccount.account.name,
      status: a.status,
      notes: a.notes,
    })),
    projects: e.projects.map((p) => ({
      id: p.project.id,
      name: p.project.name,
      role: p.role,
      allocationPercent: p.allocationPercent,
    })),
  };
}

/** Salary Payable and Employee Advances in the ledger vs the payroll records (should match). */
export async function payrollReconciliation(db: Db) {
  const payable = await accountForRole(db, 'SALARY_PAYABLE');
  const advances = await accountForRole(db, 'EMPLOYEE_ADVANCES');
  const bal = await ledgerBalances(db, [payable, advances], '9999-12-31');
  const rec = await db.salaryRecord.aggregate({
    where: { status: 'ACCRUED' },
    _sum: { net: true, paid: true, advanceRecovery: true },
  });
  const adv = await db.employeeAdvance.aggregate({
    where: { status: 'POSTED' },
    _sum: { amount: true },
  });
  const ledgerPayable = (bal.get(payable) ?? new Decimal(0)).negated();
  const recordsPayable = d(rec._sum.net).minus(d(rec._sum.paid));
  const ledgerAdvances = bal.get(advances) ?? new Decimal(0);
  const recordsAdvances = d(adv._sum.amount).minus(d(rec._sum.advanceRecovery));
  return {
    salaryPayable: {
      ledger: toMoneyString(ledgerPayable),
      records: toMoneyString(recordsPayable),
      difference: toMoneyString(ledgerPayable.minus(recordsPayable)),
    },
    advances: {
      ledger: toMoneyString(ledgerAdvances),
      records: toMoneyString(recordsAdvances),
      difference: toMoneyString(ledgerAdvances.minus(recordsAdvances)),
    },
  };
}
