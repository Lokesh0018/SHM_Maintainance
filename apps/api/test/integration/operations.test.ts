import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, businessToday } from '@businessos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { runOperationsDueJob } from '../../src/modules/operations-due.job.js';
import { PASSWORD, createTestContext, signIn, type Session } from './helpers.js';

/**
 * Phase 6 acceptance: invoiced / collected are separate; allocated costs trace to source bills;
 * service fee ≠ client ad budget; installment balances are correct; no double posting.
 */
const { app, db } = createTestContext();
const USER = 'ops-tester@example.com';
const TODAY = businessToday();
const uid = () => randomBytes(4).toString('hex');
let s: Session;
let bankId = '';
let expenseAccount = '';

const api = {
  get: (p: string) => s.agent.get(`/api/v1${p}`),
  post: (p: string, body?: object) =>
    s.agent
      .post(`/api/v1${p}`)
      .set('X-CSRF-Token', s.csrf)
      .send(body ?? {}),
  put: (p: string, body: object) =>
    s.agent.put(`/api/v1${p}`).set('X-CSRF-Token', s.csrf).send(body),
};

const party = {
  contactName: '',
  email: '',
  phone: '',
  gstin: '',
  pan: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  stateCode: '',
  postalCode: '',
  notes: '',
};
async function client() {
  const r = await api.post('/clients', {
    ...party,
    name: `Ops Client ${uid()}`,
    clientType: 'BUSINESS',
  });
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}
async function postedBill(amount: string) {
  const v = await api.post('/vendors', { ...party, name: `Ops Vendor ${uid()}` });
  expect(v.status).toBe(201);
  const d = await api.post('/bills', {
    vendorId: v.body.data.id as string,
    vendorBillNumber: `OB-${uid()}`,
    billDate: TODAY,
    dueDate: TODAY,
    notes: '',
    lines: [
      {
        description: 'Cameras and NVR',
        quantity: '1',
        unitPrice: amount,
        discount: '0',
        taxType: 'IGST',
        taxRate: '18',
        accountId: expenseAccount,
      },
    ],
  });
  expect(d.status).toBe(201);
  const billId = d.body.data.id as string;
  expect((await api.post(`/bills/${billId}/post`)).status).toBe(200);
  const lines = (await api.get(`/bills/${billId}/allocatable-lines`)).body.data as {
    id: string;
    available: string;
  }[];
  return { billId, lineId: lines[0]?.id ?? '' };
}
function receipt(clientId: string, amount: string, invoiceId: string) {
  return api.post('/payments', {
    direction: 'RECEIPT',
    partyId: clientId,
    paymentDate: TODAY,
    amount,
    bankAccountId: bankId,
    method: 'BANK_TRANSFER',
    reference: '',
    notes: '',
    allocations: [{ documentId: invoiceId, amount }],
  });
}
async function entryLines(entryId: string) {
  const lines = await db.journalLine.findMany({
    where: { journalEntryId: entryId },
    include: { account: true },
  });
  return lines.map((l) => ({
    code: l.account.code,
    type: l.account.accountType,
    debit: l.debit.toFixed(2),
    credit: l.credit.toFixed(2),
  }));
}
const journalCount = () => db.journalEntry.count();

beforeAll(async () => {
  const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
  const passwordHash = await hashPassword(PASSWORD);
  const u = await db.user.upsert({
    where: { email: USER },
    create: { email: USER, name: 'Ops Tester', passwordHash },
    update: { passwordHash, isActive: true, mustChangePassword: false },
  });
  await db.loginAttempt.deleteMany({ where: { email: USER } });
  await db.userRole.upsert({
    where: { userId_roleId: { userId: u.id, roleId: role.id } },
    create: { userId: u.id, roleId: role.id },
    update: {},
  });
  s = await signIn(app, USER);
  const banks = await db.bankAccount.findMany({ include: { account: true } });
  bankId = banks.find((b) => b.account.code === '1010')?.id ?? '';
  expenseAccount = (await db.account.findUniqueOrThrow({ where: { code: '5010' } })).id;
});
afterAll(async () => {
  await db.$disconnect();
});

describe('digital marketing', () => {
  async function contract() {
    const r = await api.post('/marketing/contracts', {
      clientId: await client(),
      packageName: 'Growth',
      services: ['SEO', 'ADS'],
      serviceFee: '20000',
      feeInterval: 'MONTHLY',
      taxType: 'CGST_SGST',
      taxRate: '18',
      adBudget: '100000',
      startDate: TODAY,
      endDate: '',
      renewalDate: TODAY,
      status: 'ACTIVE',
      notes: '',
    });
    expect(r.status).toBe(201);
    return r.body.data as { id: string };
  }
  const fund = (contractId: string, type: string, amount: string) =>
    api.post(`/marketing/contracts/${contractId}/client-funds`, {
      type,
      date: TODAY,
      amount,
      bankAccountId: bankId,
      campaignId: '',
      reference: '',
      notes: '',
    });

  it('keeps the service fee (revenue) apart from client ad money (liability)', async () => {
    const c = await contract();
    const fee = await api.post(`/marketing/contracts/${c.id}/fee-invoices`, {
      issueDate: TODAY,
      dueDate: TODAY,
      periodLabel: 'December 2026',
      amount: '20000',
    });
    expect(fee.status).toBe(201);
    const inv = await db.invoice.findUniqueOrThrow({
      where: { id: fee.body.data.invoiceId as string },
    });
    expect(
      (await entryLines(inv.journalEntryId ?? '')).find((l) => l.code === '4030')?.credit,
    ).toBe('20000.00');

    const deposit = await fund(c.id, 'DEPOSIT', '50000');
    expect(deposit.status).toBe(201);
    const txn = await db.clientFundTransaction.findFirstOrThrow({ where: { contractId: c.id } });
    const lines = await entryLines(txn.journalEntryId);
    expect(lines.find((l) => l.code === '2200')?.credit).toBe('50000.00');
    expect(lines.find((l) => l.code === '1010')?.debit).toBe('50000.00');
    expect(lines.some((l) => l.type === 'INCOME')).toBe(false);

    expect((await fund(c.id, 'SPEND', '30000')).status).toBe(201);
    const overspend = await fund(c.id, 'SPEND', '25000');
    expect(overspend.status).toBe(400);
    expect((await fund(c.id, 'REFUND', '20000')).status).toBe(201);

    const d = (await api.get(`/marketing/contracts/${c.id}`)).body.data;
    expect(d.fees.invoiced).toBe('23600.00');
    expect(d.funds).toEqual({
      budget: '100000.00',
      deposited: '50000.00',
      spent: '30000.00',
      refunded: '20000.00',
      balance: '0.00',
    });
    // The deposit cannot be voided while its money has been spent.
    const v = await api.post(`/marketing/client-funds/${txn.id}/void`, {
      reason: 'Test',
      date: TODAY,
    });
    expect(v.status).toBe(422);
    const recon = (await api.get('/marketing/client-funds/reconciliation')).body.data;
    expect(recon.difference).toBe('0.00');
  });

  it('voids client funds by exact reversal', async () => {
    const c = await contract();
    await fund(c.id, 'DEPOSIT', '1000');
    const txn = await db.clientFundTransaction.findFirstOrThrow({ where: { contractId: c.id } });
    const v = await api.post(`/marketing/client-funds/${txn.id}/void`, {
      reason: 'Duplicate entry',
      date: TODAY,
    });
    expect(v.status).toBe(200);
    expect(v.body.data.funds.balance).toBe('0.00');
    expect(
      (await api.post(`/marketing/client-funds/${txn.id}/void`, { reason: 'Again', date: TODAY }))
        .status,
    ).toBe(409);
    expect((await api.get('/marketing/client-funds/reconciliation')).body.data.difference).toBe(
      '0.00',
    );
  });

  it('allocates costs from posted bills without posting them again', async () => {
    const c = await contract();
    const { billId, lineId } = await postedBill('50000');
    const before = await journalCount();
    const allocate = (category: string, amount: string) =>
      api.post('/cost-allocations', {
        targetType: 'MARKETING_CONTRACT',
        targetId: c.id,
        vendorBillLineId: lineId,
        category,
        amount,
        notes: '',
      });
    expect((await allocate('AD_AGENCY', '30000')).status).toBe(201);
    expect(await journalCount()).toBe(before);
    expect((await allocate('AD_AGENCY', '20000.01')).status).toBe(400);
    expect((await allocate('TRAINER', '1')).status).toBe(400);

    let d = (await api.get(`/marketing/contracts/${c.id}`)).body.data;
    expect(d.agencyCost).toBe('30000.00');
    expect(d.costs[0].bill.id).toBe(billId);

    // Voiding the source bill removes its cost from the contract.
    expect(
      (await api.post(`/bills/${billId}/void`, { reason: 'Wrong vendor', date: TODAY })).status,
    ).toBe(200);
    d = (await api.get(`/marketing/contracts/${c.id}`)).body.data;
    expect(d.agencyCost).toBe('0.00');
  });

  it('raises a renewal reminder once', async () => {
    const c = await contract();
    await runOperationsDueJob(db);
    await runOperationsDueJob(db);
    expect(
      await db.notification.count({ where: { entityId: c.id, type: 'marketing.renewal_due' } }),
    ).toBe(1);
  });
});

describe('training', () => {
  async function batch(capacity = '') {
    const inst = await api.post('/training/institutions', {
      name: `Institute ${uid()}`,
      contactName: '',
      phone: '',
      email: '',
      city: 'Madurai',
      isActive: true,
    });
    expect(inst.status).toBe(201);
    const course = await api.post('/training/courses', {
      institutionId: inst.body.data.id as string,
      name: 'Full-stack development',
      code: 'FSD',
      durationHours: '120',
      fee: '30000',
      taxType: 'CGST_SGST',
      taxRate: '18',
      isActive: true,
    });
    expect(course.status).toBe(201);
    const b = await api.post('/training/batches', {
      courseId: course.body.data.id as string,
      name: `Jan ${uid()}`,
      startDate: TODAY,
      endDate: '',
      trainerName: 'Trainer A',
      capacity,
      status: 'RUNNING',
    });
    expect(b.status).toBe(201);
    return b.body.data as { id: string };
  }
  const enrolBody = (name: string, installments: { dueDate: string; amount: string }[]) => ({
    studentId: '',
    student: { name, email: '', phone: '98765 43210' },
    enrolledOn: TODAY,
    fee: '30000',
    installments,
  });

  it('tracks installment balances through invoices and receipts', async () => {
    const b = await batch();
    const bad = await api.post(
      `/training/batches/${b.id}/enrollments`,
      enrolBody('Priya', [{ dueDate: TODAY, amount: '10000' }]),
    );
    expect(bad.status).toBe(400);
    const r = await api.post(
      `/training/batches/${b.id}/enrollments`,
      enrolBody(`Priya ${uid()}`, [
        { dueDate: TODAY, amount: '10000' },
        { dueDate: '2027-01-15', amount: '10000' },
        { dueDate: '2027-02-15', amount: '10000' },
      ]),
    );
    expect(r.status).toBe(201);
    let e = r.body.data.enrollments[0];
    expect(e.totalWithTax).toBe('35400.00');
    expect(e.notYetInvoiced).toBe('35400.00');
    const studentClient = await db.client.findUniqueOrThrow({
      where: { id: e.student.clientId as string },
    });
    expect(studentClient.clientType).toBe('INDIVIDUAL');

    const first = e.installments[0];
    const inv = await api.post(`/training/installments/${first.id as string}/invoice`, {
      issueDate: TODAY,
    });
    expect(inv.status).toBe(201);
    expect(
      (await api.post(`/training/installments/${first.id as string}/invoice`, { issueDate: TODAY }))
        .status,
    ).toBe(409);
    expect(
      (await receipt(e.student.clientId as string, '5000.00', inv.body.data.invoiceId as string))
        .status,
    ).toBe(201);

    let d = (await api.get(`/training/batches/${b.id}`)).body.data;
    e = d.enrollments[0];
    expect(e.invoiced).toBe('11800.00');
    expect(e.paid).toBe('5000.00');
    expect(e.outstanding).toBe('6800.00');
    expect(e.notYetInvoiced).toBe('23600.00');
    expect(d.figures.revenue).toBe('10000.00');

    // Reschedule the remaining 20,000 into four parts; a wrong total is refused.
    const wrong = await api.put(`/training/enrollments/${e.id as string}/installments`, {
      installments: [{ dueDate: '2027-01-15', amount: '15000' }],
    });
    expect(wrong.status).toBe(400);
    const ok = await api.put(`/training/enrollments/${e.id as string}/installments`, {
      installments: ['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15'].map((dueDate) => ({
        dueDate,
        amount: '5000',
      })),
    });
    expect(ok.status).toBe(204);
    d = (await api.get(`/training/batches/${b.id}`)).body.data;
    expect(d.enrollments[0].installments).toHaveLength(5);
    expect(d.enrollments[0].notYetInvoiced).toBe('23600.00');

    // Trainer cost from a posted bill gives the batch margin.
    const { lineId } = await postedBill('4000');
    await api.post('/cost-allocations', {
      targetType: 'BATCH',
      targetId: b.id,
      vendorBillLineId: lineId,
      category: 'TRAINER',
      amount: '4000',
      notes: '',
    });
    d = (await api.get(`/training/batches/${b.id}`)).body.data;
    expect(d.figures.cost).toBe('4000.00');
    expect(d.figures.margin).toBe('6000.00');
  });

  it('enforces capacity and one enrolment per student', async () => {
    const b = await batch('1');
    const plan = [{ dueDate: TODAY, amount: '30000' }];
    const first = await api.post(
      `/training/batches/${b.id}/enrollments`,
      enrolBody(`Arun ${uid()}`, plan),
    );
    expect(first.status).toBe(201);
    const full = await api.post(
      `/training/batches/${b.id}/enrollments`,
      enrolBody(`Kavi ${uid()}`, plan),
    );
    expect(full.status).toBe(422);
    const studentId = first.body.data.enrollments[0].student.id as string;
    await api.put(`/training/batches/${b.id}`, {
      courseId: (await db.trainingBatch.findUniqueOrThrow({ where: { id: b.id } })).courseId,
      name: `Big ${uid()}`,
      startDate: TODAY,
      endDate: '',
      trainerName: '',
      capacity: '',
      status: 'RUNNING',
    });
    const dup = await api.post(`/training/batches/${b.id}/enrollments`, {
      ...enrolBody('x', plan),
      studentId,
      student: null,
    });
    expect(dup.status).toBe(409);
  });
});
