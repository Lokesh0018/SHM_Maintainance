import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, addDays, businessToday, financialYearOf } from '@businessos/shared';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { hashPassword } from '../../src/lib/password.js';
import type { Mailer } from '../../src/modules/email/email.service.js';
import { createNotifications } from '../../src/modules/notifications/notifications.service.js';
import { testEnv } from '../test-env.js';
import { PASSWORD, signIn, type Session } from './helpers.js';

/**
 * Phase 8 acceptance: reports reconcile to the posted ledger; FY boundaries are right; jobs are
 * observable and safe to rerun; no duplicate notifications, emails or postings from retries.
 */
const env = testEnv();
const db = createDb(env.DATABASE_URL, 4);
const sent: { to: string[]; subject: string }[] = [];
let failSends = false;
const mailer: Mailer = {
  from: 'alerts@example.com',
  send: (m) => {
    if (failSends) return Promise.reject(new Error('SMTP 421 try later'));
    sent.push({ to: m.to, subject: m.subject });
    return Promise.resolve();
  },
};
const app = createApp(
  { db, env, logger: pino({ level: 'silent' }), razorpay: null, mailer },
  { disableRateLimit: true, processWebhooksInline: false },
);
const USER = 'reports-tester@example.com';
const TODAY = businessToday();
const uid = () => randomBytes(4).toString('hex');
let s: Session;
let bankId = '';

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

beforeAll(async () => {
  const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
  const passwordHash = await hashPassword(PASSWORD);
  const u = await db.user.upsert({
    where: { email: USER },
    create: { email: USER, name: 'Reports Tester', passwordHash },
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
});
afterAll(async () => {
  await db.$disconnect();
});

describe('financial statements reconcile to the ledger', () => {
  it('balance sheet balances and splits earnings at the financial-year boundary', async () => {
    const fy = financialYearOf(TODAY);
    const today = (await api.get(`/reports/balance-sheet?asOf=${TODAY}`)).body.data;
    expect(today.balanced).toBe(true);
    const pl = (await api.get(`/reports/profit-loss?from=${fy.startDate}&to=${TODAY}`)).body.data;
    expect(today.currentYearEarnings).toBe(pl.netProfit);

    const lastDayPrev = addDays(fy.startDate, -1);
    const before = (await api.get(`/reports/balance-sheet?asOf=${lastDayPrev}`)).body.data;
    const after = (await api.get(`/reports/balance-sheet?asOf=${fy.startDate}`)).body.data;
    expect(before.balanced && after.balanced).toBe(true);
    // On 1 April, last year's earnings move into "prior years"; the total cannot change.
    expect(after.financialYear).toBe(fy.label);
    expect(before.financialYear).not.toBe(fy.label);
    const firstDay = (await api.get(`/reports/profit-loss?from=${fy.startDate}&to=${fy.startDate}`))
      .body.data;
    expect(after.currentYearEarnings).toBe(firstDay.netProfit);
    expect(Number(after.priorYearsUnclosed)).toBeCloseTo(
      Number(before.currentYearEarnings) + Number(before.priorYearsUnclosed),
      2,
    );
  });

  it('cash-flow statement equals the change in cash and ignores own-account transfers', async () => {
    const fy = financialYearOf(TODAY);
    const cf = (await api.get(`/reports/cash-flow?from=${fy.startDate}&to=${TODAY}`)).body.data;
    expect(cf.reconciled).toBe(true);
    const cash = (await api.get(`/reports/cash?from=${fy.startDate}&to=${TODAY}`)).body.data;
    expect(cf.netChange).toBe(cash.netMovement);

    const banks = await db.bankAccount.findMany({ include: { account: true } });
    const cashId = banks.find((b) => b.account.code === '1000')?.id ?? '';
    const day = TODAY;
    const beforeT = (await api.get(`/reports/cash-flow?from=${day}&to=${day}`)).body.data;
    expect(
      (
        await api.post('/transfers', {
          transferDate: day,
          fromBankAccountId: bankId,
          toBankAccountId: cashId,
          amount: '1234.56',
          reference: '',
          notes: '',
        })
      ).status,
    ).toBe(201);
    const afterT = (await api.get(`/reports/cash-flow?from=${day}&to=${day}`)).body.data;
    expect(afterT.netChange).toBe(beforeT.netChange);
    expect(afterT.reconciled).toBe(true);
  });

  it('recurring revenue reflects contracts (commitments) separately from collections', async () => {
    const before = (await api.get(`/reports/recurring-revenue?from=${TODAY}&to=${TODAY}`)).body
      .data;
    const clientRes = await api.post('/clients', {
      name: `RR Client ${uid()}`,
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
    const plan = await api.post('/maintenance/plans', {
      name: `RR Plan ${uid()}`,
      description: '',
      interval: 'QUARTERLY',
      price: '9000',
      taxType: 'NONE',
      taxRate: '0',
      isActive: true,
    });
    await api.post('/maintenance/contracts', {
      clientId: clientRes.body.data.id as string,
      websiteId: '',
      planId: plan.body.data.id as string,
      description: 'Quarterly care',
      interval: 'QUARTERLY',
      agreedPrice: '9000',
      taxType: 'NONE',
      taxRate: '0',
      startDate: TODAY,
      endDate: '',
      autoRenew: true,
      billingMethod: 'MANUAL',
      notes: '',
    });
    const after = (await api.get(`/reports/recurring-revenue?from=${TODAY}&to=${TODAY}`)).body.data;
    expect(Number(after.amc.mrr) - Number(before.amc.mrr)).toBeCloseTo(3000, 2);
    expect(Number(after.amc.activeContracts)).toBe(Number(before.amc.activeContracts) + 1);
    expect(after.amc.collected).toBe(before.amc.collected);
  });

  it('salary summary reconciles to salary-accrual postings', async () => {
    const month = TODAY.slice(0, 7);
    const r = (await api.get(`/reports/salary-summary?from=${month}&to=${month}`)).body.data;
    expect(r.reconciled).toBe(true);
    expect(r.ledgerExpense).toBe(r.totals.expense);
  });

  it('renewal forecast projects each upcoming renewal in its month', async () => {
    await api.post('/software-subscriptions', {
      provider: 'Forecast',
      product: `Tool ${uid()}`,
      plan: '',
      accountOwner: '',
      amount: '500',
      currency: 'INR',
      amountInr: '',
      billingInterval: 'MONTHLY',
      startDate: TODAY,
      renewalDate: addDays(TODAY, 1),
      paymentMethod: 'CARD',
      vendorId: '',
      verticalId: '',
      projectId: '',
      autoRenew: true,
      status: 'ACTIVE',
      notes: '',
    });
    const f = (await api.get('/reports/renewal-forecast?months=3')).body.data;
    const mine = f.items.filter((i: { name: string }) => i.name.startsWith('Forecast Tool'));
    expect(mine.length).toBeGreaterThanOrEqual(3);
    const total = f.buckets.reduce(
      (a: number, b: { estimatedCost: string }) => a + Number(b.estimatedCost),
      0,
    );
    expect(total).toBeCloseTo(Number(f.totalEstimatedCost), 2);
  });
});

describe('email notifications and jobs', () => {
  it('emails each alert once, records failures and never resends automatically', async () => {
    await api.put('/settings/email', {
      enabled: true,
      recipients: ['owner@example.com'],
      minSeverity: 'WARNING',
    });
    const key = uid();
    await createNotifications(db, [
      {
        type: 'test.alert',
        severity: 'CRITICAL',
        title: `Critical ${key}`,
        dedupeKey: `t:${key}:c`,
      },
      { type: 'test.alert', severity: 'INFO', title: `Info ${key}`, dedupeKey: `t:${key}:i` },
    ]);
    const run = () => api.post('/system/jobs/notifications.email/run');
    const sentBefore = sent.length;
    expect((await run()).status).toBe(200);
    await run();
    expect(sent.length - sentBefore).toBe(1);
    expect(sent.at(-1)?.subject).toContain(`Critical ${key}`);
    const info = await db.notification.findUniqueOrThrow({ where: { dedupeKey: `t:${key}:i` } });
    expect(info.emailStatus).toBe('SKIPPED');

    failSends = true;
    await createNotifications(db, [
      { type: 'test.alert', severity: 'WARNING', title: `Warn ${key}`, dedupeKey: `t:${key}:w` },
    ]);
    expect((await run()).status).toBe(500);
    failSends = false;
    const count = sent.length;
    await run();
    expect(sent.length).toBe(count); // failed alert is not resent by the scheduler
    const failed = await db.notification.findUniqueOrThrow({ where: { dedupeKey: `t:${key}:w` } });
    expect(failed.emailStatus).toBe('FAILED');
    expect(
      (await api.post('/settings/email/retry-failed')).body.data.queued,
    ).toBeGreaterThanOrEqual(1);
    await run();
    expect(sent.length).toBe(count + 1);
    await api.put('/settings/email', {
      enabled: false,
      recipients: ['owner@example.com'],
      minSeverity: 'WARNING',
    });
  });

  it('shows every job with its last run and is safe to rerun', async () => {
    const before = await db.notification.count();
    expect((await api.post('/system/jobs/operations.due_reminders/run')).status).toBe(200);
    const mid = await db.notification.count();
    expect((await api.post('/system/jobs/operations.due_reminders/run')).status).toBe(200);
    expect(await db.notification.count()).toBe(mid);
    expect(mid).toBeGreaterThanOrEqual(before);
    const status = (await api.get('/system/jobs/status')).body.data as {
      name: string;
      lastRun: { status: string } | null;
    }[];
    expect(status.find((j) => j.name === 'operations.due_reminders')?.lastRun?.status).toBe(
      'SUCCEEDED',
    );
    expect(status.map((j) => j.name)).toContain('notifications.email');
    expect((await api.post('/system/jobs/nope/run')).status).toBe(404);
  });
});

describe('bank statement import', () => {
  it('imports once, keeps genuine identical rows and auto-matches only unambiguous lines', async () => {
    // A ledger receipt with a unique amount on this bank account.
    const unique = `${String(70000 + Math.floor(Math.random() * 9999))}.37`;
    const c = await api.post('/clients', {
      name: `Import Client ${uid()}`,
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
    expect(
      (
        await api.post('/payments', {
          direction: 'RECEIPT',
          partyId: c.body.data.id as string,
          paymentDate: TODAY,
          amount: unique,
          bankAccountId: bankId,
          method: 'BANK_TRANSFER',
          reference: '',
          notes: '',
          allocations: [],
        })
      ).status,
    ).toBe(201);
    const ref = uid();
    const rows = [
      { txnDate: TODAY, description: `NEFT ${ref}`, amount: unique, reference: ref },
      { txnDate: TODAY, description: `Bank charge ${ref}`, amount: '-11.80', reference: '' },
      { txnDate: TODAY, description: `Bank charge ${ref}`, amount: '-11.80', reference: '' },
    ];
    const first = await api.post(`/bank-accounts/${bankId}/statement/import`, { rows });
    expect(first.status).toBe(201);
    expect(first.body.data).toEqual({ imported: 3, duplicates: 0, autoMatched: 0 });
    const again = await api.post(`/bank-accounts/${bankId}/statement/import`, { rows });
    expect(again.body.data).toEqual({ imported: 0, duplicates: 3, autoMatched: 0 });

    const sugg = (await api.get(`/bank-accounts/${bankId}/match-suggestions`)).body.data as {
      description: string;
      candidates: unknown[];
    }[];
    expect(sugg.find((x) => x.description === `NEFT ${ref}`)?.candidates).toHaveLength(1);
    const auto = await api.post(`/bank-accounts/${bankId}/auto-match`);
    expect(auto.body.data.matched).toBeGreaterThanOrEqual(1);
    const line = await db.bankStatementLine.findFirstOrThrow({
      where: { description: `NEFT ${ref}` },
    });
    expect(line.matchedLineId).not.toBeNull();
    const charges = await db.bankStatementLine.findMany({
      where: { description: `Bank charge ${ref}` },
    });
    expect(charges.every((x) => x.matchedLineId === null)).toBe(true);
  });
});
