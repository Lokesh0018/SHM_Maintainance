import { PERMISSIONS, dateRangeQuerySchema, emailSettingsSchema } from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../http/route.js';
import { AppError } from '../lib/errors.js';
import { inTransaction } from '../lib/transactions.js';
import { emailOverview, retryFailedEmails, saveEmailSettings } from './email/email.service.js';
import { recurringRevenue } from './reports/statements.service.js';

const P = PERMISSIONS;
const reports = { kind: 'permission', permission: P.REPORTS_READ } as const;
const tags = ['Reports'];

const reportRoutes: AnyRoute[] = [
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
];

const settingsEmailRoutes: AnyRoute[] = [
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

export const phase8Routes: AnyRoute[] = [...reportRoutes, ...settingsEmailRoutes];
