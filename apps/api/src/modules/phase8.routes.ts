import {
  PERMISSIONS,
  asOfQuerySchema,
  dateRangeQuerySchema,
  emailSettingsSchema,
  forecastQuerySchema,
  monthRangeQuerySchema,
  statementImportSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../http/route.js';
import { AppError, Errors } from '../lib/errors.js';
import { inTransaction } from '../lib/transactions.js';
import {
  autoMatch,
  importStatement,
  matchSuggestions,
} from './banking/statement-import.service.js';
import { emailOverview, retryFailedEmails, saveEmailSettings } from './email/email.service.js';
import { runRecordedJob } from './jobs/job-runs.js';
import { JOB_DEFS, jobStatuses } from './jobs/registry.js';
import { integrityChecks } from './system/integrity.service.js';
import {
  balanceSheet,
  cashFlow,
  recurringRevenue,
  renewalForecast,
  salarySummary,
} from './reports/statements.service.js';

const P = PERMISSIONS;
const reports = { kind: 'permission', permission: P.REPORTS_READ } as const;
const tags = ['Reports'];

const reportRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/reports/balance-sheet',
    summary: 'Balance sheet as of a date (assets = liabilities + equity is checked)',
    tags,
    access: reports,
    query: asOfQuerySchema,
    async handler({ deps, query }) {
      return { data: await balanceSheet(deps.db, query.asOf) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/reports/cash-flow',
    summary: 'Cash-flow statement (direct method), reconciled to cash balances',
    tags,
    access: reports,
    query: dateRangeQuerySchema,
    async handler({ deps, query }) {
      return { data: await cashFlow(deps.db, query.from, query.to) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/reports/recurring-revenue',
    summary:
      'Contracted recurring value vs invoiced vs collected; autopay collections and failures',
    tags,
    access: reports,
    query: dateRangeQuerySchema,
    async handler({ deps, query }) {
      return { data: await recurringRevenue(deps.db, query.from, query.to) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/reports/renewal-forecast',
    summary: 'Domains, hosting, SSL, servers, software and AMC ends in the next N months',
    tags,
    access: reports,
    query: forecastQuerySchema,
    async handler({ deps, query }) {
      return { data: await renewalForecast(deps.db, query.months) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/reports/salary-summary',
    summary: 'Monthly salary totals reconciled to salary-accrual postings (needs hr:read)',
    tags,
    access: reports,
    query: monthRangeQuerySchema,
    async handler({ deps, query, session }) {
      if (!session().user.permissions.includes(P.HR_READ)) throw Errors.forbidden();
      return { data: await salarySummary(deps.db, query.from, query.to) };
    },
  }),
];

const systemRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/system/integrity',
    summary: 'Financial invariants over the whole ledger (read-only)',
    tags: ['System'],
    access: { kind: 'permission', permission: P.SYSTEM_STATUS_READ },
    async handler({ deps }) {
      return { data: await integrityChecks(deps.db) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/system/jobs/status',
    summary: 'Each background job with its last run, last success and failures in 7 days',
    tags: ['System'],
    access: { kind: 'permission', permission: P.SYSTEM_STATUS_READ },
    async handler({ deps }) {
      return { data: await jobStatuses(deps.db) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/system/jobs/:name/run',
    summary: 'Run a job now (jobs are idempotent: safe to rerun)',
    tags: ['System'],
    access: { kind: 'permission', permission: P.SETTINGS_WRITE },
    params: z.object({ name: z.string().max(80) }),
    async handler({ deps, params }) {
      const job = JOB_DEFS.find((j) => j.name === params.name);
      if (!job) throw Errors.notFound('Job');
      const result = await runRecordedJob(deps.db, deps.logger, job.name, 'MANUAL', () =>
        job.run({
          db: deps.db,
          logger: deps.logger,
          env: deps.env,
          razorpay: deps.razorpay,
          mailer: deps.mailer,
        }),
      );
      return { data: result };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/settings/email',
    summary: 'Email notification settings and delivery counts',
    tags: ['Settings'],
    access: { kind: 'permission', permission: P.SETTINGS_READ },
    async handler({ deps }) {
      return { data: await emailOverview(deps.db, deps.mailer) };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/settings/email',
    summary: 'Turn email notifications on/off, recipients and minimum severity',
    tags: ['Settings'],
    access: { kind: 'permission', permission: P.SETTINGS_WRITE },
    body: emailSettingsSchema,
    async handler({ deps, body, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveEmailSettings(tx, body, { userId: session().user.id, meta }),
      );
      return { data: await emailOverview(deps.db, deps.mailer) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/settings/email/test',
    summary: 'Send a test email to the recipients',
    tags: ['Settings'],
    access: { kind: 'permission', permission: P.SETTINGS_WRITE },
    rateLimit: 'auth',
    body: z.object({ to: z.array(z.email()).min(1).max(10) }),
    async handler({ deps, body }) {
      if (!deps.mailer)
        throw new AppError(503, 'SERVICE_UNAVAILABLE', 'SMTP is not configured on the server.');
      try {
        await deps.mailer.send({
          to: body.to,
          subject: 'BusinessOS test email',
          text: 'Email notifications from BusinessOS are working.',
          html: '<p>Email notifications from BusinessOS are working.</p>',
        });
      } catch (err) {
        throw new AppError(
          502,
          'GATEWAY_ERROR',
          `The mail server rejected the message: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`,
        );
      }
      return { data: { sent: true } };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/settings/email/retry-failed',
    summary: 'Queue failed emails again (after fixing the cause)',
    tags: ['Settings'],
    access: { kind: 'permission', permission: P.SETTINGS_WRITE },
    async handler({ deps }) {
      return { data: { queued: await retryFailedEmails(deps.db) } };
    },
  }),
];

const bankingImportRoutes: AnyRoute[] = [
  defineRoute({
    method: 'post',
    path: '/bank-accounts/:id/statement/import',
    summary: 'Import statement rows (duplicates are skipped by content hash)',
    tags: ['Banking'],
    access: { kind: 'permission', permission: P.BANKING_WRITE },
    params: z.object({ id: z.uuid() }),
    body: statementImportSchema,
    async handler({ deps, body, params, meta, session }) {
      const result = await inTransaction(deps.db, (tx) =>
        importStatement(tx, params.id, body, { userId: session().user.id, meta }),
      );
      return { data: result, status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/bank-accounts/:id/match-suggestions',
    summary: 'Ledger lines with the same amount within ±3 days of each unmatched statement line',
    tags: ['Banking'],
    access: { kind: 'permission', permission: P.BANKING_READ },
    params: z.object({ id: z.uuid() }),
    async handler({ deps, params }) {
      return { data: await matchSuggestions(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/bank-accounts/:id/auto-match',
    summary: 'Match only unambiguous pairs (one candidate each way)',
    tags: ['Banking'],
    access: { kind: 'permission', permission: P.BANKING_WRITE },
    params: z.object({ id: z.uuid() }),
    async handler({ deps, params, meta, session }) {
      const matched = await autoMatch(deps.db, params.id, { userId: session().user.id, meta });
      return { data: { matched } };
    },
  }),
];

export const phase8Routes: AnyRoute[] = [...reportRoutes, ...systemRoutes, ...bankingImportRoutes];
