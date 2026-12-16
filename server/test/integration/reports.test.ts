import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, addDays, businessToday, financialYearOf } from '@businessos/shared';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { hashPassword } from '../../src/lib/password.js';
import type { Mailer } from '../../src/modules/email/email.service.js';
import { runRecordedJob } from '../../src/modules/jobs/job-runs.js';
import { JOB_DEFS } from '../../src/modules/jobs/registry.js';
import { createNotifications } from '../../src/modules/notifications/notifications.service.js';
import { profitAndLoss } from '../../src/modules/reports/reports.service.js';
import { balanceSheet } from '../../src/modules/reports/statements.service.js';
import { testEnv } from '../test-env.js';
import { PASSWORD, signIn, type Session } from './helpers.js';

/**
 * Phase 8 acceptance: statements reconcile to the posted ledger; FY boundaries are right; jobs are
 * recorded and safe to rerun; no duplicate notifications or emails from retries.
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
const logger = pino({ level: 'silent' });
const app = createApp(
  { db, env, logger, razorpay: null, mailer },
  { disableRateLimit: true, processWebhooksInline: false },
);
/** Runs a registered job the way the worker does (recorded in background_job_runs). */
async function runJob(name: string): Promise<'ok' | 'failed'> {
  const job = JOB_DEFS.find((j) => j.name === name);
  if (!job) throw new Error(`Unknown job ${name}`);
  try {
    await runRecordedJob(db, logger, name, 'MANUAL', () =>
      job.run({ db, logger, env, razorpay: null, mailer }),
    );
    return 'ok';
  } catch {
    return 'failed';
  }
}
const USER = 'reports-tester@example.com';
const TODAY = businessToday();
const uid = () => randomBytes(4).toString('hex');
let s: Session;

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
});
afterAll(async () => {
  await db.$disconnect();
});

describe('financial statements reconcile to the ledger', () => {
  it('balance sheet balances and splits earnings at the financial-year boundary', async () => {
    const fy = financialYearOf(TODAY);
    const today = await balanceSheet(db, TODAY);
    expect(today.balanced).toBe(true);
    const pl = await profitAndLoss(db, fy.startDate, TODAY);
    expect(today.currentYearEarnings).toBe(pl.netProfit);

    const lastDayPrev = addDays(fy.startDate, -1);
    const before = await balanceSheet(db, lastDayPrev);
    const after = await balanceSheet(db, fy.startDate);
    expect(before.balanced && after.balanced).toBe(true);
    // On 1 April, last year's earnings move into "prior years"; the total cannot change.
    expect(after.financialYear).toBe(fy.label);
    expect(before.financialYear).not.toBe(fy.label);
    const firstDay = await profitAndLoss(db, fy.startDate, fy.startDate);
    expect(after.currentYearEarnings).toBe(firstDay.netProfit);
    expect(Number(after.priorYearsUnclosed)).toBeCloseTo(
      Number(before.currentYearEarnings) + Number(before.priorYearsUnclosed),
      2,
    );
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
    const run = () => runJob('notifications.email');
    const sentBefore = sent.length;
    expect(await run()).toBe('ok');
    await run();
    expect(sent.length - sentBefore).toBe(1);
    expect(sent.at(-1)?.subject).toContain(`Critical ${key}`);
    const info = await db.notification.findUniqueOrThrow({ where: { dedupeKey: `t:${key}:i` } });
    expect(info.emailStatus).toBe('SKIPPED');

    failSends = true;
    await createNotifications(db, [
      { type: 'test.alert', severity: 'WARNING', title: `Warn ${key}`, dedupeKey: `t:${key}:w` },
    ]);
    expect(await run()).toBe('failed');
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

  it('records every job run and is safe to rerun', async () => {
    const before = await db.notification.count();
    expect(await runJob('operations.due_reminders')).toBe('ok');
    const mid = await db.notification.count();
    expect(await runJob('operations.due_reminders')).toBe('ok');
    expect(await db.notification.count()).toBe(mid);
    expect(mid).toBeGreaterThanOrEqual(before);
    const last = await db.backgroundJobRun.findFirst({
      where: { jobName: 'operations.due_reminders' },
      orderBy: { startedAt: 'desc' },
    });
    expect(last?.status).toBe('SUCCEEDED');
    expect(JOB_DEFS.map((j) => j.name)).toContain('notifications.email');
  });
});
