import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, businessToday } from '@businessos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { PASSWORD, createTestContext, createUser, signIn, type Session } from './helpers.js';

/**
 * Phase 3 acceptance: invoices, bills, payments, transfers and reports against real MySQL.
 * Ledger data accumulates across runs by design, so assertions use fresh parties and deltas,
 * while reconciliation checks run over the whole ledger.
 */
const { app, db } = createTestContext();
const USER = 'finance-tester@example.com';
let s: Session;
const TODAY = businessToday();
const D = (day: number) =>
  `${TODAY.slice(0, 7)}-${String(Math.min(day, Number(TODAY.slice(8, 10)))).padStart(2, '0')}`;

let verticals: Record<string, string> = {};
let accounts: Record<string, string> = {};
let bankId = '';
let cashId = '';

const uid = () => randomBytes(4).toString('hex');
const api = {
  get: (p: string) => s.agent.get(`/api/v1${p}`),
  post: (p: string, body?: object) =>
    s.agent
      .post(`/api/v1${p}`)
      .set('X-CSRF-Token', s.csrf)
      .send(body ?? {}),
  put: (p: string, body: object) =>
    s.agent.put(`/api/v1${p}`).set('X-CSRF-Token', s.csrf).send(body),
  del: (p: string) => s.agent.delete(`/api/v1${p}`).set('X-CSRF-Token', s.csrf),
};

async function ensureUser(): Promise<void> {
  const existing = await db.user.findUnique({ where: { email: USER } });
  if (!existing) {
    await createUser(db, { email: USER });
    return;
  }
  await db.user.update({
    where: { id: existing.id },
    data: { passwordHash: await hashPassword(PASSWORD), isActive: true, mustChangePassword: false },
  });
  await db.loginAttempt.deleteMany({ where: { email: USER } });
  await db.userTotp.deleteMany({ where: { userId: existing.id } });
  const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
  await db.userRole.upsert({
    where: { userId_roleId: { userId: existing.id, roleId: role.id } },
    create: { userId: existing.id, roleId: role.id },
    update: {},
  });
}

async function newClient() {
  const r = await api.post('/clients', {
    name: `Client ${uid()}`,
    clientType: 'BUSINESS',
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
  });
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}
async function newVendor() {
  const r = await api.post('/vendors', {
    name: `Vendor ${uid()}`,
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
  });
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}

const line = (o: Record<string, string> = {}) => ({
  description: 'Service',
  quantity: '1',
  unitPrice: '1000',
  discount: '0',
  taxType: 'NONE',
  taxRate: '0',
  ...o,
});

async function issuedInvoice(clientId: string, lines: object[], date = D(1)) {
  const d = await api.post('/invoices', {
    clientId,
    issueDate: date,
    dueDate: date,
    notes: '',
    terms: '',
    lines,
  });
  expect(d.status).toBe(201);
  const i = await api.post(`/invoices/${d.body.data.id as string}/issue`);
  expect(i.status).toBe(200);
  return i.body.data as {
    id: string;
    invoiceNumber: string;
    total: string;
    outstanding: string;
    status: string;
    journalEntryId: string;
  };
}
async function recordedBill(vendorId: string, lines: object[], date = D(1)) {
  const d = await api.post('/bills', {
    vendorId,
    vendorBillNumber: `VB-${uid()}`,
    billDate: date,
    dueDate: date,
    notes: '',
    lines,
  });
  expect(d.status).toBe(201);
  const p = await api.post(`/bills/${d.body.data.id as string}/post`);
  expect(p.status).toBe(200);
  return p.body.data as {
    id: string;
    billNumber: string;
    total: string;
    outstanding: string;
    status: string;
  };
}
function receipt(
  partyId: string,
  amount: string,
  allocations: { documentId: string; amount: string }[],
  date = D(2),
) {
  return api.post('/payments', {
    direction: 'RECEIPT',
    partyId,
    paymentDate: date,
    amount,
    bankAccountId: bankId,
    method: 'BANK_TRANSFER',
    reference: '',
    notes: '',
    allocations,
  });
}
function vendorPayment(
  partyId: string,
  amount: string,
  allocations: { documentId: string; amount: string }[],
  date = D(2),
) {
  return api.post('/payments', {
    direction: 'DISBURSEMENT',
    partyId,
    paymentDate: date,
    amount,
    bankAccountId: bankId,
    method: 'UPI',
    reference: '',
    notes: '',
    allocations,
  });
}

async function balance(accountId: string): Promise<string> {
  const rows = await db.$queryRaw<{ b: { toString(): string } }[]>`
    SELECT COALESCE(SUM(l.debit - l.credit), 0) AS b FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE l.account_id = ${accountId} AND e.status IN ('POSTED', 'REVERSED')`;
  return Number(rows[0]?.b.toString() ?? '0').toFixed(2);
}
const delta = (after: string, before: string) => (Number(after) - Number(before)).toFixed(2);

async function entryLines(entryId: string) {
  const lines = await db.journalLine.findMany({
    where: { journalEntryId: entryId },
    include: { account: true },
  });
  return lines.map((l) => ({
    code: l.account.code,
    debit: l.debit.toFixed(2),
    credit: l.credit.toFixed(2),
  }));
}

beforeAll(async () => {
  await ensureUser();
  s = await signIn(app, USER);
  const v = await db.businessVertical.findMany();
  verticals = Object.fromEntries(v.map((x) => [x.key, x.id]));
  const a = await db.account.findMany({
    where: {
      code: {
        in: [
          '1000',
          '1010',
          '1100',
          '2000',
          '2300',
          '1210',
          '4000',
          '4010',
          '5010',
          '2101',
          '2102',
          '3900',
        ],
      },
    },
  });
  accounts = Object.fromEntries(a.map((x) => [x.code, x.id]));
  const banks = await db.bankAccount.findMany({ include: { account: true } });
  bankId = banks.find((b) => b.account.code === '1010')?.id ?? '';
  cashId = banks.find((b) => b.account.code === '1000')?.id ?? '';
  expect(bankId && cashId).toBeTruthy();
});
afterAll(async () => {
  await db.$disconnect();
});

describe('invoices', () => {
  it('issues an invoice: AR debit, revenue by business line, GST output; editing is then blocked', async () => {
    const clientId = await newClient();
    const arBefore = await balance(accounts['1100'] ?? '');
    const inv = await issuedInvoice(clientId, [
      line({
        verticalId: verticals.WEBSITE ?? '',
        quantity: '2',
        unitPrice: '5000',
        discount: '1000',
      }),
      line({
        verticalId: verticals.AMC ?? '',
        unitPrice: '1000.05',
        taxType: 'CGST_SGST',
        taxRate: '18',
      }),
    ]);
    expect(inv.invoiceNumber).toMatch(/^INV\/\d{2}-\d{2}\/\d{5}$/);
    expect(inv.status).toBe('ISSUED');
    // 9000 + 1000.05 taxable, tax 180.01 (90.01 + 90.00)
    expect(inv.total).toBe('10180.06');
    expect(delta(await balance(accounts['1100'] ?? ''), arBefore)).toBe('10180.06');

    const lines = await entryLines(inv.journalEntryId);
    expect(lines).toEqual(
      expect.arrayContaining([
        { code: '1100', debit: '10180.06', credit: '0.00' },
        { code: '4000', debit: '0.00', credit: '9000.00' },
        { code: '4010', debit: '0.00', credit: '1000.05' },
        { code: '2101', debit: '0.00', credit: '90.01' },
        { code: '2102', debit: '0.00', credit: '90.00' },
      ]),
    );
    const put = await api.put(`/invoices/${inv.id}`, {
      clientId,
      issueDate: D(1),
      dueDate: D(1),
      notes: '',
      terms: '',
      lines: [line({ verticalId: verticals.WEBSITE ?? '' })],
    });
    expect(put.status).toBe(409);
    expect((await api.del(`/invoices/${inv.id}`)).status).toBe(409);
    await expect(
      db.$executeRaw`UPDATE invoice_lines SET unit_price = 1 WHERE invoice_id = ${inv.id}`,
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
  });

  it('rejects zero-total invoices and discounts above the line amount', async () => {
    const clientId = await newClient();
    const zero = await api.post('/invoices', {
      clientId,
      issueDate: D(1),
      dueDate: D(1),
      notes: '',
      terms: '',
      lines: [line({ verticalId: verticals.OTHER ?? '', unitPrice: '0' })],
    });
    expect(zero.status).toBe(400);
    const disc = await api.post('/invoices', {
      clientId,
      issueDate: D(1),
      dueDate: D(1),
      notes: '',
      terms: '',
      lines: [line({ verticalId: verticals.OTHER ?? '', discount: '1000.01' })],
    });
    expect(disc.status).toBe(400);
  });

  it('cancels an unpaid invoice by exact reversal; paid invoices cannot be cancelled', async () => {
    const clientId = await newClient();
    const arBefore = await balance(accounts['1100'] ?? '');
    const inv = await issuedInvoice(clientId, [line({ verticalId: verticals.WEBSITE ?? '' })]);
    const voided = await api.post(`/invoices/${inv.id}/void`, {
      date: D(3),
      reason: 'Raised in error',
    });
    expect(voided.status).toBe(200);
    expect(voided.body.data.status).toBe('VOID');
    expect(await balance(accounts['1100'] ?? '')).toBe(arBefore);

    const paidInv = await issuedInvoice(clientId, [line({ verticalId: verticals.WEBSITE ?? '' })]);
    expect(
      (await receipt(clientId, '100', [{ documentId: paidInv.id, amount: '100' }])).status,
    ).toBe(201);
    expect(
      (await api.post(`/invoices/${paidInv.id}/void`, { date: D(3), reason: 'Customer cancelled' }))
        .status,
    ).toBe(422);
  });
});

describe('receipts and allocation', () => {
  it('keeps invoice and payment distinct: receipts move cash and AR, never revenue', async () => {
    const clientId = await newClient();
    const inv = await issuedInvoice(clientId, [
      line({ verticalId: verticals.WEBSITE ?? '', unitPrice: '10000' }),
    ]);
    const revBefore = await balance(accounts['4000'] ?? '');
    const bankBefore = await balance(accounts['1010'] ?? '');

    const r1 = await receipt(clientId, '4000', [{ documentId: inv.id, amount: '4000' }]);
    expect(r1.status).toBe(201);
    expect(r1.body.data.paymentNumber).toMatch(/^RCT\/\d{2}-\d{2}\/\d{5}$/);
    let i = (await api.get(`/invoices/${inv.id}`)).body.data;
    expect([i.status, i.amountPaid, i.outstanding]).toEqual([
      'PARTIALLY_PAID',
      '4000.00',
      '6000.00',
    ]);

    const over = await receipt(clientId, '6000.01', [{ documentId: inv.id, amount: '6000.01' }]);
    expect(over.status).toBe(400);

    expect((await receipt(clientId, '6000', [{ documentId: inv.id, amount: '6000' }])).status).toBe(
      201,
    );
    i = (await api.get(`/invoices/${inv.id}`)).body.data;
    expect([i.status, i.outstanding]).toEqual(['PAID', '0.00']);
    expect(i.allocations).toHaveLength(2);

    expect(await balance(accounts['4000'] ?? '')).toBe(revBefore);
    expect(delta(await balance(accounts['1010'] ?? ''), bankBefore)).toBe('10000.00');
  });

  it('holds an overpayment as a customer advance and applies it to a later invoice', async () => {
    const clientId = await newClient();
    const inv1 = await issuedInvoice(clientId, [
      line({ verticalId: verticals.AMC ?? '', unitPrice: '10000' }),
    ]);
    const advBefore = await balance(accounts['2300'] ?? '');
    const r = await receipt(clientId, '12000', [{ documentId: inv1.id, amount: '10000' }]);
    expect(r.status).toBe(201);
    expect(r.body.data.unallocated).toBe('2000.00');
    expect(delta(await balance(accounts['2300'] ?? ''), advBefore)).toBe('-2000.00');

    const inv2 = await issuedInvoice(
      clientId,
      [line({ verticalId: verticals.AMC ?? '', unitPrice: '1500' })],
      D(3),
    );
    const tooMuch = await api.post(`/payments/${r.body.data.id as string}/allocations`, {
      allocationDate: D(3),
      allocations: [{ documentId: inv2.id, amount: '1500.01' }],
    });
    expect(tooMuch.status).toBe(400);
    const applied = await api.post(`/payments/${r.body.data.id as string}/allocations`, {
      allocationDate: D(3),
      allocations: [{ documentId: inv2.id, amount: '1500' }],
    });
    expect(applied.status).toBe(200);
    expect(applied.body.data.unallocated).toBe('500.00');
    expect((await api.get(`/invoices/${inv2.id}`)).body.data.status).toBe('PAID');
    expect(delta(await balance(accounts['2300'] ?? ''), advBefore)).toBe('-500.00');
    expect((await api.get(`/clients/${clientId}`)).body.data.advance).toBe('500.00');
  });

  it('rejects allocations to another client and totals above the payment', async () => {
    const a = await newClient();
    const b = await newClient();
    const invB = await issuedInvoice(b, [line({ verticalId: verticals.OTHER ?? '' })]);
    expect((await receipt(a, '100', [{ documentId: invB.id, amount: '100' }])).status).toBe(400);
    const invA = await issuedInvoice(a, [line({ verticalId: verticals.OTHER ?? '' })]);
    expect((await receipt(a, '100', [{ documentId: invA.id, amount: '200' }])).status).toBe(400);
  });

  it('voiding a payment reverses its postings and restores the invoice', async () => {
    const clientId = await newClient();
    const inv = await issuedInvoice(clientId, [
      line({ verticalId: verticals.WEBSITE ?? '', unitPrice: '3000' }),
    ]);
    const arBefore = await balance(accounts['1100'] ?? '');
    const bankBefore = await balance(accounts['1010'] ?? '');
    const r = await receipt(clientId, '3500', [{ documentId: inv.id, amount: '3000' }]);
    const v = await api.post(`/payments/${r.body.data.id as string}/void`, {
      date: D(4),
      reason: 'Bounced cheque',
    });
    expect(v.status).toBe(200);
    expect(v.body.data.status).toBe('VOID');
    const i = (await api.get(`/invoices/${inv.id}`)).body.data;
    expect([i.status, i.outstanding]).toEqual(['ISSUED', '3000.00']);
    expect(await balance(accounts['1100'] ?? '')).toBe(arBefore);
    expect(await balance(accounts['1010'] ?? '')).toBe(bankBefore);
    expect(
      (
        await api.post(`/payments/${r.body.data.id as string}/void`, {
          date: D(4),
          reason: 'again',
        })
      ).status,
    ).toBe(409);
  });

  it('never over-allocates an invoice under concurrent receipts', async () => {
    const clientId = await newClient();
    const inv = await issuedInvoice(clientId, [
      line({ verticalId: verticals.OTHER ?? '', unitPrice: '700' }),
    ]);
    const results = await Promise.all(
      [1, 2, 3].map(() => receipt(clientId, '700', [{ documentId: inv.id, amount: '700' }])),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 400)).toHaveLength(2);
    const i = (await api.get(`/invoices/${inv.id}`)).body.data;
    expect([i.status, i.amountPaid]).toEqual(['PAID', '700.00']);
  });
});

describe('vendor bills and payments', () => {
  it('keeps bill and payment distinct and supports partial payment', async () => {
    const vendorId = await newVendor();
    const apBefore = await balance(accounts['2000'] ?? '');
    const expBefore = await balance(accounts['5010'] ?? '');
    const bill = await recordedBill(vendorId, [
      line({ accountId: accounts['5010'] ?? '', unitPrice: '2000' }),
    ]);
    expect(bill.billNumber).toMatch(/^BILL\/\d{2}-\d{2}\/\d{5}$/);
    expect(delta(await balance(accounts['2000'] ?? ''), apBefore)).toBe('-2000.00');
    expect(delta(await balance(accounts['5010'] ?? ''), expBefore)).toBe('2000.00');

    expect(
      (await vendorPayment(vendorId, '500', [{ documentId: bill.id, amount: '500' }])).status,
    ).toBe(201);
    let b = (await api.get(`/bills/${bill.id}`)).body.data;
    expect([b.status, b.outstanding]).toEqual(['PARTIALLY_PAID', '1500.00']);
    expect(
      (await vendorPayment(vendorId, '1500', [{ documentId: bill.id, amount: '1500' }])).status,
    ).toBe(201);
    b = (await api.get(`/bills/${bill.id}`)).body.data;
    expect(b.status).toBe('PAID');
    expect(await balance(accounts['2000'] ?? '')).toBe(apBefore);
    // Paying the bill does not add expense again.
    expect(delta(await balance(accounts['5010'] ?? ''), expBefore)).toBe('2000.00');
  });

  it('rejects bills that debit cash, control or income accounts, and duplicate vendor bill numbers', async () => {
    const vendorId = await newVendor();
    for (const code of ['1010', '1100', '4000']) {
      const r = await api.post('/bills', {
        vendorId,
        vendorBillNumber: `X-${uid()}`,
        billDate: D(1),
        dueDate: D(1),
        notes: '',
        lines: [line({ accountId: accounts[code] ?? '' })],
      });
      expect(r.status).toBe(400);
    }
    const number = `DUP-${uid()}`;
    const first = await api.post('/bills', {
      vendorId,
      vendorBillNumber: number,
      billDate: D(1),
      dueDate: D(1),
      notes: '',
      lines: [line({ accountId: accounts['5010'] ?? '' })],
    });
    expect(first.status).toBe(201);
    const dup = await api.post('/bills', {
      vendorId,
      vendorBillNumber: number,
      billDate: D(1),
      dueDate: D(1),
      notes: '',
      lines: [line({ accountId: accounts['5010'] ?? '' })],
    });
    expect(dup.status).toBe(400);
  });
});

describe('banking', () => {
  it('internal transfers move cash between accounts without touching income or expense', async () => {
    const plBefore = (
      await api.get(`/reports/profit-loss?from=${TODAY.slice(0, 7)}-01&to=${TODAY}`)
    ).body.data;
    const cashBefore = (await api.get(`/reports/cash?from=${TODAY.slice(0, 7)}-01&to=${TODAY}`))
      .body.data;
    const bankBefore = await balance(accounts['1010'] ?? '');
    const cashAcctBefore = await balance(accounts['1000'] ?? '');

    const t = await api.post('/transfers', {
      transferDate: D(5),
      fromBankAccountId: bankId,
      toBankAccountId: cashId,
      amount: '750',
      reference: '',
      notes: '',
    });
    expect(t.status).toBe(201);
    expect(t.body.data.transferNumber).toMatch(/^TRF\//);
    expect(delta(await balance(accounts['1010'] ?? ''), bankBefore)).toBe('-750.00');
    expect(delta(await balance(accounts['1000'] ?? ''), cashAcctBefore)).toBe('750.00');

    const plAfter = (await api.get(`/reports/profit-loss?from=${TODAY.slice(0, 7)}-01&to=${TODAY}`))
      .body.data;
    const cashAfter = (await api.get(`/reports/cash?from=${TODAY.slice(0, 7)}-01&to=${TODAY}`)).body
      .data;
    expect([plAfter.totalIncome, plAfter.totalExpenses]).toEqual([
      plBefore.totalIncome,
      plBefore.totalExpenses,
    ]);
    expect([cashAfter.totalReceived, cashAfter.totalPaid]).toEqual([
      cashBefore.totalReceived,
      cashBefore.totalPaid,
    ]);
    expect(cashAfter.closingBalance).toBe(cashBefore.closingBalance);

    const same = await api.post('/transfers', {
      transferDate: D(5),
      fromBankAccountId: bankId,
      toBankAccountId: bankId,
      amount: '1',
      reference: '',
      notes: '',
    });
    expect(same.status).toBe(400);
  });

  it('creates a bank account with an opening balance and reconciles statement lines', async () => {
    const code = `B${uid()}`;
    const created = await api.post('/bank-accounts', {
      name: `Test Bank ${code}`,
      code,
      kind: 'BANK',
      bankName: 'HDFC',
      accountNumberLast4: '1234',
      ifsc: 'HDFC0001234',
      openingBalance: '5000',
      openingDate: D(1),
    });
    expect(created.status).toBe(201);
    expect(created.body.data.balance).toBe('5000.00');
    const id = created.body.data.id as string;

    const sl = await api.post(`/bank-accounts/${id}/statement-lines`, {
      txnDate: D(1),
      description: 'Opening',
      amount: '5000',
      reference: '',
    });
    expect(sl.status).toBe(201);
    const rec = (await api.get(`/bank-accounts/${id}/reconciliation?asOf=${TODAY}`)).body.data;
    expect(rec.ledgerBalance).toBe('5000.00');
    expect(rec.unmatchedLedger).toHaveLength(1);
    const ledgerLine = rec.unmatchedLedger[0].journalLineId as string;

    const wrong = await api.post(`/bank-accounts/${id}/statement-lines`, {
      txnDate: D(1),
      description: 'Wrong',
      amount: '-10',
      reference: '',
    });
    expect(
      (
        await api.post(`/statement-lines/${wrong.body.data.id as string}/match`, {
          journalLineId: ledgerLine,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await api.post(`/statement-lines/${sl.body.data.id as string}/match`, {
          journalLineId: ledgerLine,
        })
      ).status,
    ).toBe(204);
    const after = (await api.get(`/bank-accounts/${id}/reconciliation?asOf=${TODAY}`)).body.data;
    expect(after.unmatchedLedger).toHaveLength(0);
    expect(after.matchedCount).toBe(1);
  });
});

describe('control accounts and reconciliation', () => {
  it('blocks manual journals to receivable, payable and advance accounts', async () => {
    const res = await api.post('/ledger/journals', {
      entryDate: D(1),
      description: 'Manual AR',
      lines: [
        { accountId: accounts['1100'], debit: '10', credit: '0', description: '' },
        { accountId: accounts['4000'], debit: '0', credit: '10', description: '' },
      ],
    });
    expect(res.status).toBe(422);
  });

  it('receivables and payables reconcile to their ledger control accounts', async () => {
    const ar = (await api.get(`/reports/receivables?asOf=${TODAY}`)).body.data;
    const ap = (await api.get(`/reports/payables?asOf=${TODAY}`)).body.data;
    expect(ar.reconciled).toBe(true);
    expect(ap.reconciled).toBe(true);
    const sumParties = (ar.parties as { buckets: { total: string } }[]).reduce(
      (acc, p) => acc + Math.round(Number(p.buckets.total) * 100),
      0,
    );
    expect((sumParties / 100).toFixed(2)).toBe(ar.totals.total);
  });

  it('the cash report reconciles to the cash-account ledger balances', async () => {
    const fyStart =
      TODAY.slice(5, 7) >= '04'
        ? `${TODAY.slice(0, 4)}-04-01`
        : `${Number(TODAY.slice(0, 4)) - 1}-04-01`;
    const cash = (await api.get(`/reports/cash?from=${fyStart}&to=${TODAY}`)).body.data;
    expect(cash.reconciled).toBe(true);
    const tb = (await api.get(`/ledger/trial-balance?from=${fyStart}&to=${TODAY}`)).body.data;
    const cashAccounts = new Set(
      (cash.accounts as { accountId: string }[]).map((a) => a.accountId),
    );
    const tbCash = (tb.rows as { accountId: string; closingDebit: string; closingCredit: string }[])
      .filter((r) => cashAccounts.has(r.accountId))
      .reduce(
        (acc, r) => acc + Math.round((Number(r.closingDebit) - Number(r.closingCredit)) * 100),
        0,
      );
    expect((tbCash / 100).toFixed(2)).toBe(cash.closingBalance);
  });

  it('profit and loss equals the income and expense nets of the trial balance', async () => {
    const from = `${TODAY.slice(0, 7)}-01`;
    const pl = (await api.get(`/reports/profit-loss?from=${from}&to=${TODAY}`)).body.data;
    const tb = (await api.get(`/ledger/trial-balance?from=${from}&to=${TODAY}`)).body.data;
    const cents = (v: string) => Math.round(Number(v) * 100);
    let income = 0;
    let expense = 0;
    for (const r of tb.rows as {
      accountType: string;
      periodDebit: string;
      periodCredit: string;
    }[]) {
      if (r.accountType === 'INCOME') income += cents(r.periodCredit) - cents(r.periodDebit);
      if (r.accountType === 'EXPENSE') expense += cents(r.periodDebit) - cents(r.periodCredit);
    }
    expect([cents(pl.totalIncome), cents(pl.totalExpenses), cents(pl.netProfit)]).toEqual([
      income,
      expense,
      income - expense,
    ]);
  });

  it('the dashboard uses the same figures as the reports', async () => {
    const from = `${TODAY.slice(0, 7)}-01`;
    const dash = (await api.get(`/dashboard/overview?from=${from}&to=${TODAY}`)).body.data;
    const pl = (await api.get(`/reports/profit-loss?from=${from}&to=${TODAY}`)).body.data;
    const ar = (await api.get(`/reports/receivables?asOf=${TODAY}`)).body.data;
    const cash = (await api.get(`/reports/cash?from=${from}&to=${TODAY}`)).body.data;
    expect(dash.kpis.revenue).toBe(pl.totalIncome);
    expect(dash.kpis.netProfit).toBe(pl.netProfit);
    expect(dash.kpis.receivables).toBe(ar.totals.total);
    expect(dash.kpis.cashReceived).toBe(cash.totalReceived);
    expect(dash.kpis.cashBalance).toBe(cash.closingBalance);
    expect(dash.monthly.length).toBeGreaterThan(0);
  });
});
