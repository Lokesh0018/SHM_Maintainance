import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, addMonths, businessToday } from '@businessos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { runOperationsDueJob } from '../../src/modules/operations-due.job.js';
import { PASSWORD, createTestContext, signIn, type Session } from './helpers.js';

/**
 * Phase 7 acceptance: pipeline ≠ revenue; purchase orders ≠ expenses; bills and payments reconcile;
 * salary accrual ≠ salary payment; software recurring costs are visible.
 */
const { app, db } = createTestContext();
const USER = 'resources-tester@example.com';
const TODAY = businessToday();
const MONTH = TODAY.slice(0, 7);
const uid = () => randomBytes(4).toString('hex');
let s: Session;
let bankId = '';
let verticalId = '';
const accounts: Record<string, string> = {};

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
const journals = () => db.journalEntry.count();
async function balance(code: string): Promise<number> {
  const rows = await db.$queryRaw<{ b: { toString(): string } }[]>`
    SELECT COALESCE(SUM(l.debit - l.credit), 0) AS b FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE l.account_id = ${accounts[code] ?? ''} AND e.status IN ('POSTED', 'REVERSED')`;
  return Number(rows[0]?.b.toString() ?? '0');
}
async function entryLines(entryId: string) {
  const lines = await db.journalLine.findMany({
    where: { journalEntryId: entryId },
    include: { account: true },
  });
  return Object.fromEntries(
    lines.map((l) => [l.account.code, Number(l.debit.toString()) - Number(l.credit.toString())]),
  );
}

beforeAll(async () => {
  const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
  const passwordHash = await hashPassword(PASSWORD);
  const u = await db.user.upsert({
    where: { email: USER },
    create: { email: USER, name: 'Resources Tester', passwordHash },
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
  verticalId = (await db.businessVertical.findUniqueOrThrow({ where: { key: 'WEBSITE' } })).id;
  for (const a of await db.account.findMany({
    where: { code: { in: ['1010', '1220', '2000', '2150', '2400', '4000', '5000', '5010'] } },
  }))
    accounts[a.code] = a.id;
});
afterAll(async () => {
  await db.$disconnect();
});

const quoteLine = (price: string) => ({
  description: 'Website redesign',
  quantity: '1',
  unitPrice: price,
  discount: '0',
  taxType: 'CGST_SGST',
  taxRate: '18',
  verticalId,
});

describe('sales pipeline', () => {
  it('keeps leads, quotations and orders out of revenue until an invoice is issued', async () => {
    const before = await journals();
    const lead = await api.post('/crm/leads', {
      title: 'New corporate website',
      companyName: `Acme ${uid()}`,
      contactName: 'Ravi',
      email: '',
      phone: '',
      source: 'REFERRAL',
      status: 'NEW',
      verticalId,
      estimatedValue: '500000',
      expectedCloseDate: '',
      nextFollowUp: TODAY,
      clientId: '',
      lostReason: '',
      notes: '',
    });
    expect(lead.status).toBe(201);
    const leadId = lead.body.data.id as string;
    expect(lead.body.data.leadNumber).toMatch(/^LEAD\//);
    const act = await api.post(`/crm/leads/${leadId}/activities`, {
      type: 'CALL',
      occurredOn: TODAY,
      summary: 'Discussed scope',
      nextFollowUp: '',
    });
    expect(act.body.data.status).toBe('CONTACTED');

    const quote = await api.post('/crm/quotations', {
      leadId,
      clientId: '',
      issueDate: TODAY,
      validUntil: TODAY,
      notes: '',
      terms: '',
      lines: [quoteLine('100000')],
    });
    expect(quote.status).toBe(201);
    const qid = quote.body.data.id as string;
    // Draft edits replace revision 1; once sent, a change creates revision 2.
    await api.put(`/crm/quotations/${qid}`, {
      leadId,
      clientId: '',
      issueDate: TODAY,
      validUntil: TODAY,
      notes: '',
      terms: '',
      lines: [quoteLine('110000')],
    });
    await api.post(`/crm/quotations/${qid}/send`);
    const revised = await api.put(`/crm/quotations/${qid}`, {
      leadId,
      clientId: '',
      issueDate: TODAY,
      validUntil: TODAY,
      notes: 'Discounted',
      terms: '',
      lines: [quoteLine('100000')],
    });
    expect(revised.body.data.currentRevision).toBe(2);
    expect(revised.body.data.revisions.map((r: { total: string }) => r.total)).toEqual([
      '118000.00',
      '129800.00',
    ]);
    await api.post(`/crm/quotations/${qid}/send`);
    const noClient = await api.post(`/crm/quotations/${qid}/decision`, {
      decision: 'ACCEPTED',
      note: '',
      clientId: '',
    });
    expect(noClient.status).toBe(400);
    const converted = await api.post(`/crm/leads/${leadId}/convert`);
    expect(converted.body.data.client).not.toBeNull();
    const accepted = await api.post(`/crm/quotations/${qid}/decision`, {
      decision: 'ACCEPTED',
      note: 'Signed',
      clientId: '',
    });
    expect(accepted.body.data.status).toBe('ACCEPTED');
    expect((await api.get(`/crm/leads/${leadId}`)).body.data.status).toBe('WON');

    const order = await api.post(`/crm/quotations/${qid}/sales-order`, {
      orderDate: TODAY,
      customerReference: 'PO-77',
    });
    expect(order.status).toBe(201);
    expect(
      (
        await api.post(`/crm/quotations/${qid}/sales-order`, {
          orderDate: TODAY,
          customerReference: '',
        })
      ).status,
    ).toBe(409);
    const oid = order.body.data.id as string;
    expect(order.body.data.total).toBe('118000.00');
    expect(order.body.data.invoiced).toBe('0.00');

    // Nothing so far touched the ledger.
    expect(await journals()).toBe(before);
    const pipe = (await api.get('/crm/pipeline')).body.data;
    expect(pipe.stages.find((x: { status: string }) => x.status === 'WON').count).toBeGreaterThan(
      0,
    );

    const draft = await api.post(`/crm/sales-orders/${oid}/invoice`, {
      issueDate: TODAY,
      dueDate: TODAY,
    });
    expect(draft.status).toBe(201);
    expect(
      (await api.post(`/crm/sales-orders/${oid}/invoice`, { issueDate: TODAY, dueDate: TODAY }))
        .status,
    ).toBe(409);
    expect(await journals()).toBe(before);
    expect((await api.post(`/invoices/${draft.body.data.invoiceId as string}/issue`)).status).toBe(
      200,
    );
    const o = (await api.get(`/crm/sales-orders/${oid}`)).body.data;
    expect(o.invoiced).toBe('118000.00');
    expect(o.remainingToInvoice).toBe('0.00');
    expect(await journals()).toBe(before + 1);
    expect(
      (await api.post(`/crm/sales-orders/${oid}/status`, { status: 'CANCELLED' })).status,
    ).toBe(422);
  });
});

describe('purchase orders', () => {
  it('posts nothing until a bill is recorded, then reconciles bill and payment', async () => {
    const v = await api.post('/vendors', { ...party, name: `Supplier ${uid()}` });
    const vendorId = v.body.data.id as string;
    const before = await journals();
    const ap0 = await balance('2000');
    const po = await api.post('/purchase-orders', {
      vendorId,
      orderDate: TODAY,
      expectedDate: '',
      notes: '',
      lines: [
        {
          description: 'Laptops',
          quantity: '2',
          unitPrice: '50000',
          discount: '0',
          taxType: 'NONE',
          taxRate: '0',
          accountId: accounts['5010'],
        },
      ],
    });
    expect(po.status).toBe(201);
    const poId = po.body.data.id as string;
    expect(
      (
        await api.post(`/purchase-orders/${poId}/bill`, {
          vendorBillNumber: 'X',
          billDate: TODAY,
          dueDate: TODAY,
        })
      ).status,
    ).toBe(422); // must be issued first
    await api.post(`/purchase-orders/${poId}/status`, { status: 'ISSUED' });
    expect(await journals()).toBe(before);

    const bill = await api.post(`/purchase-orders/${poId}/bill`, {
      vendorBillNumber: `INV-${uid()}`,
      billDate: TODAY,
      dueDate: TODAY,
    });
    expect(bill.status).toBe(201);
    const billId = bill.body.data.billId as string;
    expect(await journals()).toBe(before); // a draft bill posts nothing either
    expect((await api.post(`/bills/${billId}/post`)).status).toBe(200);
    expect(await balance('2000')).toBeCloseTo(ap0 - 100000, 2);

    const pay = await api.post('/payments', {
      direction: 'DISBURSEMENT',
      partyId: vendorId,
      paymentDate: TODAY,
      amount: '100000',
      bankAccountId: bankId,
      method: 'BANK_TRANSFER',
      reference: '',
      notes: '',
      allocations: [{ documentId: billId, amount: '100000' }],
    });
    expect(pay.status).toBe(201);
    expect(await balance('2000')).toBeCloseTo(ap0, 2);
    const d = (await api.get(`/purchase-orders/${poId}`)).body.data;
    expect(d.billed).toBe('100000.00');
    expect(d.paid).toBe('100000.00');
    expect(d.remainingToBill).toBe('0.00');
    expect(d.bills[0].status).toBe('PAID');
    expect(
      (await api.post(`/purchase-orders/${poId}/status`, { status: 'CANCELLED' })).status,
    ).toBe(422);
  });
});

describe('payroll', () => {
  it('accrues salary separately from paying it, with advances and TDS', async () => {
    const e = await api.post('/hr/employees', {
      name: `Employee ${uid()}`,
      designation: 'Developer',
      department: 'Engineering',
      email: '',
      phone: '',
      joiningDate: addMonths(TODAY, -6),
      exitDate: '',
      status: 'ACTIVE',
      notes: '',
    });
    expect(e.status).toBe(201);
    const empId = e.body.data.id as string;
    expect(e.body.data.code).toMatch(/^EMP-\d{4}$/);
    await api.post(`/hr/employees/${empId}/structures`, {
      effectiveFrom: addMonths(TODAY, -6),
      basic: '30000',
      allowances: '5000',
      notes: '',
    });
    const recon0 = (await api.get('/hr/payroll/reconciliation')).body.data;

    expect(
      (
        await api.post(`/hr/employees/${empId}/advances`, {
          date: TODAY,
          amount: '10000',
          bankAccountId: bankId,
          notes: '',
        })
      ).status,
    ).toBe(201);
    const prep = await api.post('/hr/payroll/prepare', { month: MONTH });
    expect(prep.status).toBe(200);
    await api.post('/hr/payroll/prepare', { month: MONTH }); // idempotent
    const month = (await api.get(`/hr/payroll?month=${MONTH}`)).body.data;
    const mine = month.records.filter((r: { employee: { id: string } }) => r.employee.id === empId);
    expect(mine).toHaveLength(1);
    const rec = mine[0] as { id: string; gross: string; status: string };
    expect(rec.gross).toBe('35000.00');
    expect(rec.status).toBe('DRAFT');

    const tooMuch = await api.put(`/hr/salaries/${rec.id}`, {
      gross: '35000',
      incentives: '0',
      unpaidLeave: '0',
      tds: '0',
      advanceRecovery: '12000',
      notes: '',
    });
    expect(tooMuch.status).toBe(400);
    await api.put(`/hr/salaries/${rec.id}`, {
      gross: '35000',
      incentives: '2000',
      unpaidLeave: '1000',
      tds: '1500',
      advanceRecovery: '4000',
      notes: '',
    });
    const bank0 = await balance('1010');
    expect((await api.post(`/hr/salaries/${rec.id}/accrue`)).status).toBe(204);
    const accrued = await db.salaryRecord.findUniqueOrThrow({ where: { id: rec.id } });
    expect(accrued.expense.toFixed(2)).toBe('36000.00');
    expect(accrued.net.toFixed(2)).toBe('30500.00');
    const lines = await entryLines(accrued.journalEntryId ?? '');
    expect(lines['5000']).toBe(36000);
    expect(lines['2400']).toBe(-30500);
    expect(lines['2150']).toBe(-1500);
    expect(lines['1220']).toBe(-4000);
    expect(lines['1010']).toBeUndefined(); // accrual moves no money
    expect(await balance('1010')).toBe(bank0);

    expect(
      (
        await api.post(`/hr/salaries/${rec.id}/payments`, {
          date: TODAY,
          amount: '30000',
          bankAccountId: bankId,
          reference: '',
        })
      ).status,
    ).toBe(201);
    const over = await api.post(`/hr/salaries/${rec.id}/payments`, {
      date: TODAY,
      amount: '600',
      bankAccountId: bankId,
      reference: '',
    });
    expect(over.status).toBe(400);
    expect(await balance('1010')).toBeCloseTo(bank0 - 30000, 2);
    expect(
      (await api.post(`/hr/salaries/${rec.id}/void`, { reason: 'Test', date: TODAY })).status,
    ).toBe(422);

    const emp = (await api.get(`/hr/employees/${empId}`)).body.data;
    expect(emp.advanceBalance).toBe('6000.00');
    expect(emp.salaryPayable).toBe('500.00');
    const recon = (await api.get('/hr/payroll/reconciliation')).body.data;
    expect(recon.salaryPayable.difference).toBe(recon0.salaryPayable.difference);
    expect(recon.advances.difference).toBe(recon0.advances.difference);

    await expect(
      db.salaryRecord.update({ where: { id: rec.id }, data: { gross: '1' } }),
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
    const manual = await api.post('/ledger/journals', {
      entryDate: TODAY,
      description: 'Move salary payable',
      lines: [
        { accountId: accounts['2400'], debit: '100', credit: '0', description: '' },
        { accountId: accounts['1010'], debit: '0', credit: '100', description: '' },
      ],
    });
    expect([400, 422]).toContain(manual.status);
  });
});

describe('software subscriptions', () => {
  it('normalises recurring costs and links renewal bills', async () => {
    const v = await api.post('/vendors', { ...party, name: `Anthropic ${uid()}` });
    const base = {
      plan: 'Team',
      accountOwner: 'Owner',
      startDate: addMonths(TODAY, -1),
      paymentMethod: 'CARD',
      vendorId: v.body.data.id as string,
      verticalId: '',
      projectId: '',
      autoRenew: true,
      status: 'ACTIVE',
      notes: '',
    };
    const claude = await api.post('/software-subscriptions', {
      ...base,
      provider: 'Anthropic',
      product: `Claude ${uid()}`,
      amount: '20',
      currency: 'USD',
      amountInr: '1700',
      billingInterval: 'MONTHLY',
      renewalDate: TODAY,
    });
    expect(claude.status).toBe(201);
    const noInr = await api.post('/software-subscriptions', {
      ...base,
      provider: 'OpenAI',
      product: 'ChatGPT',
      amount: '20',
      currency: 'USD',
      amountInr: '',
      billingInterval: 'MONTHLY',
      renewalDate: TODAY,
    });
    expect(noInr.status).toBe(400);
    const astra = await api.post('/software-subscriptions', {
      ...base,
      provider: 'Brainstorm Force',
      product: `Astra ${uid()}`,
      amount: '24000',
      currency: 'INR',
      amountInr: '',
      billingInterval: 'ANNUAL',
      renewalDate: addMonths(TODAY, 3),
    });
    const reg = (await api.get('/software-subscriptions')).body.data;
    const c = reg.items.find((i: { id: string }) => i.id === claude.body.data.id);
    const a = reg.items.find((i: { id: string }) => i.id === astra.body.data.id);
    expect(c.monthlyInr).toBe('1700.00');
    expect(c.annualInr).toBe('20400.00');
    expect(a.monthlyInr).toBe('2000.00');
    expect(a.annualInr).toBe('24000.00');

    await runOperationsDueJob(db);
    await runOperationsDueJob(db);
    expect(
      await db.notification.count({
        where: { entityId: claude.body.data.id as string, type: 'software.renewal_due' },
      }),
    ).toBe(1);

    const before = await journals();
    const renew = await api.post(`/software-subscriptions/${claude.body.data.id as string}/renew`, {
      renewedOn: TODAY,
      createBill: true,
      vendorBillNumber: `CL-${uid()}`,
      expenseAccountId: accounts['5010'],
    });
    expect(renew.status).toBe(200);
    expect(await journals()).toBe(before); // draft bill only
    await api.post(`/bills/${renew.body.data.billId as string}/post`);
    const after = (await api.get('/software-subscriptions')).body.data.items.find(
      (i: { id: string }) => i.id === claude.body.data.id,
    );
    expect(after.renewalDate).toBe(addMonths(TODAY, 1));
    expect(after.billed12m).toBe('1700.00');
  });
});
