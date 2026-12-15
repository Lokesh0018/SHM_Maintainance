import { addDays, businessToday, type JobStatusDto } from '@businessos/shared';
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';
import type { Db } from '../../lib/db.js';
import { AMC_DUE_JOB, runAmcDueJob } from '../amc/amc-due.job.js';
import { runEmailJob, type Mailer } from '../email/email.service.js';
import { REMINDER_JOB, runExpiryReminders } from '../infrastructure/reminders.job.js';
import { runSslRefresh, SSL_REFRESH_JOB } from '../infrastructure/ssl-refresh.job.js';
import { OPERATIONS_DUE_JOB, runOperationsDueJob } from '../operations-due.job.js';
import { processDueEvents } from '../razorpay/events.service.js';
import type { RazorpayGateway } from '../razorpay/gateway.js';
import { fetchSettlements } from '../razorpay/settlements.service.js';
import { runIntegrityJob } from '../system/integrity.service.js';

export interface JobContext {
  db: Db;
  logger: Logger;
  env: Env;
  razorpay: RazorpayGateway | null;
  mailer: Mailer | null;
}

export interface JobDef {
  name: string;
  label: string;
  description: string;
  /** Run by the hourly worker tick. */
  scheduled: boolean;
  run: (ctx: JobContext) => Promise<unknown>;
}

const SYSTEM = { userId: null, meta: null };
export const EMAIL_JOB = 'notifications.email';
export const WEBHOOK_JOB = 'razorpay.process_events';
export const SETTLEMENT_JOB = 'razorpay.fetch_settlements';

/**
 * Every background job. Each is idempotent (unique keys and status guards), so running one again,
 * on schedule or by hand, never duplicates notifications, emails or postings.
 */
export const JOB_DEFS: JobDef[] = [
  // Before the reminders, so a certificate that has already renewed raises no reminder.
  {
    name: SSL_REFRESH_JOB,
    label: 'SSL auto-refresh',
    description:
      'Reads the live certificate of each auto-renewing SSL entry and records renewals automatically.',
    scheduled: true,
    run: ({ db }) => runSslRefresh(db),
  },
  {
    name: REMINDER_JOB,
    label: 'Expiry reminders',
    description: 'Domains, hosting, SSL and servers inside the reminder windows.',
    scheduled: true,
    run: ({ db }) => runExpiryReminders(db, businessToday()),
  },
  {
    name: AMC_DUE_JOB,
    label: 'AMC due and expiry',
    description: 'Manual cycles due, contracts ending, ended contracts marked expired.',
    scheduled: true,
    run: ({ db }) => runAmcDueJob(db),
  },
  {
    name: OPERATIONS_DUE_JOB,
    label: 'Operations reminders',
    description:
      'Marketing renewals, due milestones and installments, software renewals, lead follow-ups.',
    scheduled: true,
    run: ({ db }) => runOperationsDueJob(db),
  },
  {
    name: EMAIL_JOB,
    label: 'Email notifications',
    description: 'Emails new alerts as a digest (each alert at most once).',
    scheduled: true,
    run: ({ db, mailer, env }) => runEmailJob(db, mailer, env.APP_ORIGIN),
  },
  {
    name: SETTLEMENT_JOB,
    label: 'Razorpay settlements',
    description: 'Imports the settlement report for the last 4 days and posts what reconciles.',
    scheduled: true,
    run: async ({ db, razorpay }) => {
      if (!razorpay) return { skipped: 'Razorpay is not configured' };
      const results = [];
      for (let back = 3; back >= 0; back--) {
        const day = addDays(businessToday(), -back);
        results.push({ day, ...(await fetchSettlements(db, razorpay, day, SYSTEM)) });
      }
      return results;
    },
  },
  {
    name: 'system.integrity',
    label: 'Financial integrity checks',
    description:
      'Balanced entries, sub-ledgers vs control accounts, clearing and payroll balances, gap-free numbers.',
    scheduled: true,
    run: ({ db }) => runIntegrityJob(db),
  },
  {
    name: WEBHOOK_JOB,
    label: 'Razorpay webhook queue',
    description: 'Processes verified webhook events (also runs every few seconds in the worker).',
    scheduled: false,
    run: ({ db, logger }) => processDueEvents(db, logger),
  },
];

export async function jobStatuses(db: Db): Promise<JobStatusDto[]> {
  const since = new Date(Date.now() - 7 * 86_400_000);
  return Promise.all(
    JOB_DEFS.map(async (j) => {
      const [last, lastSuccess, failures7d, runs7d] = await Promise.all([
        db.backgroundJobRun.findFirst({
          where: { jobName: j.name },
          orderBy: { startedAt: 'desc' },
        }),
        db.backgroundJobRun.findFirst({
          where: { jobName: j.name, status: 'SUCCEEDED' },
          orderBy: { startedAt: 'desc' },
        }),
        db.backgroundJobRun.count({
          where: { jobName: j.name, status: 'FAILED', startedAt: { gte: since } },
        }),
        db.backgroundJobRun.count({ where: { jobName: j.name, startedAt: { gte: since } } }),
      ]);
      return {
        name: j.name,
        label: j.label,
        description: j.description,
        canRunNow: true,
        lastRun: last
          ? {
              status: last.status,
              trigger: last.trigger,
              startedAt: last.startedAt.toISOString(),
              finishedAt: last.finishedAt?.toISOString() ?? null,
              error: last.error,
              summary: last.summary,
            }
          : null,
        lastSuccessAt: lastSuccess?.startedAt.toISOString() ?? null,
        failures7d,
        runs7d,
      };
    }),
  );
}
