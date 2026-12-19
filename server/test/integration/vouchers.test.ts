import { SUPER_ADMIN_ROLE, financialYearOf } from '@businessos/shared';
import { pino } from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { ensureVoucherTable } from '../../src/modules/vouchers/voucher-table.js';
import { PASSWORD, createTestContext, signIn, type Session } from './helpers.js';

/** Payment vouchers: numbering, amount in words, PDF and the payee's public link. */
const { app, db } = createTestContext();
const USER = 'voucher-tester@example.com';
let s: Session;

const api = {
  get: (p: string) => s.agent.get(`/api/v1${p}`),
  post: (p: string, body: object) =>
    s.agent.post(`/api/v1${p}`).set('X-CSRF-Token', s.csrf).send(body),
  put: (p: string, body: object) =>
    s.agent.put(`/api/v1${p}`).set('X-CSRF-Token', s.csrf).send(body),
  delete: (p: string) => s.agent.delete(`/api/v1${p}`).set('X-CSRF-Token', s.csrf),
};

const body = {
  voucherDate: '2026-12-19',
  amount: '15000.5',
  paidTo: 'Ravi Kumar',
  whatsappNumber: '98765 43210',
  onAccountOf: 'Website maintenance, December',
  preparedBy: 'Accounts',
  receivedBy: '',
};

beforeAll(async () => {
  const passwordHash = await hashPassword(PASSWORD);
  const user = await db.user.upsert({
    where: { email: USER },
    create: { email: USER, name: 'Voucher Tester', passwordHash },
    update: { passwordHash, isActive: true, mustChangePassword: false },
  });
  await db.loginAttempt.deleteMany({ where: { email: USER } });
  const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
  await db.userRole.upsert({
    where: { userId_roleId: { userId: user.id, roleId: role.id } },
    update: {},
    create: { userId: user.id, roleId: role.id },
  });
  await db.paymentVoucher.deleteMany();
  await db.numberSequence.deleteMany({ where: { docType: 'PAYMENT_VOUCHER' } });
  s = await signIn(app, USER);
});

afterAll(async () => {
  await db.$disconnect();
});

describe('payment vouchers', () => {
  let id = '';
  let token = '';

  it('the start-up table check is a no-op when the table exists', async () => {
    await expect(ensureVoucherTable(db, pino({ level: 'silent' }))).resolves.toBeUndefined();
  });

  it('creates a numbered voucher with the amount in words', async () => {
    const res = await api.post('/vouchers', body);
    expect(res.status).toBe(201);
    const v = res.body.data;
    id = v.id;
    token = v.shareToken;
    expect(v.voucherNumber).toBe(`PV/${financialYearOf('2026-12-19').shortLabel}/00001`);
    expect(v.amount).toBe('15000.50');
    expect(v.amountInWords).toBe('Rupees Fifteen Thousand and Fifty Paise Only');
    expect(v.whatsappNumber).toBe('919876543210');
    expect(v.receivedBy).toBeNull();
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);

    const second = await api.post('/vouchers', { ...body, paidTo: 'Anita Rao' });
    expect(second.body.data.voucherNumber).toMatch(/\/00002$/);
  });

  it('validates the input', async () => {
    const res = await api.post('/vouchers', { ...body, amount: '0', whatsappNumber: '12' });
    expect(res.status).toBe(400);
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['amount', 'whatsappNumber']));
  });

  it('lists and searches', async () => {
    const all = await api.get('/vouchers');
    expect(all.body.meta.total).toBe(2);
    const found = await api.get('/vouchers?q=Anita');
    expect(found.body.data.map((v: { paidTo: string }) => v.paidTo)).toEqual(['Anita Rao']);
  });

  it('renders the PDF for signed-in users', async () => {
    const res = await api.get(`/vouchers/${id}/pdf`).buffer(true);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toContain('Payment-Voucher-PV-');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('serves the payee link without a session, only for a valid token', async () => {
    const ok = await request(app).get(`/api/v1/public/vouchers/${token}/pdf`).buffer(true);
    expect(ok.status).toBe(200);
    expect((ok.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const wrong = await request(app).get(`/api/v1/public/vouchers/${'a'.repeat(32)}/pdf`);
    expect(wrong.status).toBe(404);
    const bad = await request(app).get('/api/v1/public/vouchers/short/pdf');
    expect(bad.status).toBe(400);
  });

  it('updates without changing the number, and deletes with an audit record', async () => {
    const upd = await api.put(`/vouchers/${id}`, { ...body, amount: '2500', receivedBy: 'Ravi' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.voucherNumber).toMatch(/\/00001$/);
    expect(upd.body.data.amountInWords).toBe('Rupees Two Thousand Five Hundred Only');
    expect(upd.body.data.shareToken).toBe(token);

    expect((await api.delete(`/vouchers/${id}`)).status).toBe(204);
    expect((await api.get(`/vouchers/${id}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/public/vouchers/${token}/pdf`)).status).toBe(404);
    const audit = await db.auditLog.findMany({
      where: { entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual([
      'voucher.created',
      'voucher.updated',
      'voucher.deleted',
    ]);
  });
});
