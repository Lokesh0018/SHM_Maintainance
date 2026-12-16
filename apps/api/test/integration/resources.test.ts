import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, businessToday } from '@businessos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { PASSWORD, createTestContext, signIn, type Session } from './helpers.js';

/** Phase 7 acceptance: purchase orders ≠ expenses; bills and payments reconcile. */
const { app, db } = createTestContext();
const USER = 'resources-tester@example.com';
const TODAY = businessToday();
const uid = () => randomBytes(4).toString('hex');
let s: Session;
let bankId = '';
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
  for (const a of await db.account.findMany({
    where: { code: { in: ['1010', '1220', '2000', '2150', '2400', '4000', '5000', '5010'] } },
  }))
    accounts[a.code] = a.id;
});
afterAll(async () => {
  await db.$disconnect();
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
