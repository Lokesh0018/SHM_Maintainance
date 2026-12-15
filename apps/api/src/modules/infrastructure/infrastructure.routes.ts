import {
  ASSET_TYPES,
  PERMISSIONS,
  businessToday,
  credentialInputSchema,
  domainInputSchema,
  expiringQuerySchema,
  hostingInputSchema,
  maintenanceListQuerySchema,
  maintenanceLogInputSchema,
  reminderSettingsSchema,
  renewSchema,
  serverInputSchema,
  sslInputSchema,
  websiteInputSchema,
  websiteListQuerySchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import { runRecordedJob } from '../jobs/job-runs.js';
import {
  addCredential,
  createAsset,
  createWebsite,
  deleteCredential,
  deleteMaintenanceLog,
  expiringAssets,
  getWebsite,
  listMaintenanceLogs,
  listWebsites,
  reminderDays,
  renewAsset,
  revealCredential,
  saveMaintenanceLog,
  setReminderDays,
  updateAsset,
  updateWebsite,
  websitePortfolio,
} from './infrastructure.service.js';
import { REMINDER_JOB, runExpiryReminders } from './reminders.job.js';

const idParams = z.object({ id: z.uuid() });
const read = { kind: 'permission', permission: PERMISSIONS.INFRA_READ } as const;
const write = { kind: 'permission', permission: PERMISSIONS.INFRA_WRITE } as const;
const tags = ['Infrastructure'];

/** CRUD routes for one asset type; they all share the renewal endpoint. */
const ASSETS = [
  { type: 'DOMAIN', path: 'domains', schema: domainInputSchema, label: 'domain' },
  { type: 'HOSTING', path: 'hosting', schema: hostingInputSchema, label: 'hosting service' },
  { type: 'SSL', path: 'ssl-certificates', schema: sslInputSchema, label: 'SSL certificate' },
  { type: 'SERVER', path: 'servers', schema: serverInputSchema, label: 'server' },
] as const;

const assetRoutes: AnyRoute[] = ASSETS.flatMap((a) => [
  defineRoute({
    method: 'post',
    path: `/infrastructure/${a.path}`,
    summary: `Add a ${a.label} to a website`,
    tags,
    access: write,
    body: a.schema,
    async handler({ deps, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      const id = await inTransaction(deps.db, (tx) =>
        createAsset(tx, { type: a.type, input: body } as Parameters<typeof createAsset>[1], actor),
      );
      return { data: { id }, status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: `/infrastructure/${a.path}/:id`,
    summary: `Update a ${a.label}`,
    tags,
    access: write,
    params: idParams,
    body: a.schema,
    async handler({ deps, body, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) =>
        updateAsset(
          tx,
          params.id,
          { type: a.type, input: body } as Parameters<typeof updateAsset>[2],
          actor,
        ),
      );
      return { noContent: true };
    },
  }),
]);

export const infrastructureRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/infrastructure/websites',
    summary: 'Websites with asset counts and next expiry',
    tags,
    access: read,
    query: websiteListQuerySchema,
    async handler({ deps, query }) {
      return listWebsites(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/infrastructure/portfolio',
    summary: 'Every website with its domains, hosting, SSL and servers (overview page)',
    tags,
    access: read,
    async handler({ deps }) {
      return { data: await websitePortfolio(deps.db) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/infrastructure/websites/:id',
    summary: 'Website with domains, hosting, SSL, servers and renewal history',
    tags,
    access: read,
    params: idParams,
    async handler({ deps, params }) {
      return { data: await getWebsite(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/infrastructure/websites',
    summary: 'Create a website',
    tags,
    access: write,
    body: websiteInputSchema,
    async handler({ deps, body, meta, session }) {
      const id = await inTransaction(deps.db, (tx) =>
        createWebsite(tx, body, { userId: session().user.id, meta }),
      );
      return { data: await getWebsite(deps.db, id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/infrastructure/websites/:id',
    summary: 'Update a website (archive by setting status ARCHIVED)',
    tags,
    access: write,
    params: idParams,
    body: websiteInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        updateWebsite(tx, params.id, body, { userId: session().user.id, meta }),
      );
      return { data: await getWebsite(deps.db, params.id) };
    },
  }),
  ...assetRoutes,
  defineRoute({
    method: 'post',
    path: '/infrastructure/assets/:type/:id/renew',
    summary: 'Record a renewal (moves the expiry forward; history is append-only)',
    tags,
    access: write,
    params: z.object({ type: z.enum(ASSET_TYPES), id: z.uuid() }),
    body: renewSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        renewAsset(tx, params.type, params.id, body, {
          userId: session().user.id,
          meta,
        }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/infrastructure/servers/:id/credentials',
    summary: 'Add a credential (password-manager reference and/or encrypted secret)',
    tags,
    access: write,
    params: idParams,
    body: credentialInputSchema,
    async handler({ deps, body, params, meta, session }) {
      const id = await inTransaction(deps.db, (tx) =>
        addCredential(tx, deps.env, params.id, body, { userId: session().user.id, meta }),
      );
      return { data: { id }, status: 201 };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/infrastructure/credentials/:id',
    summary: 'Delete a credential',
    tags,
    access: write,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        deleteCredential(tx, params.id, { userId: session().user.id, meta }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/infrastructure/credentials/:id/reveal',
    summary: 'Reveal a stored secret (audited on every call)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.INFRA_SECRETS_REVEAL },
    rateLimit: 'auth',
    params: idParams,
    async handler({ deps, params, meta, session }) {
      return {
        data: await inTransaction(deps.db, (tx) =>
          revealCredential(tx, deps.env, params.id, { userId: session().user.id, meta }),
        ),
      };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/infrastructure/maintenance-logs',
    summary: 'Maintenance history (optionally for one website)',
    tags,
    access: read,
    query: maintenanceListQuerySchema,
    async handler({ deps, query }) {
      return listMaintenanceLogs(deps.db, query);
    },
  }),
  defineRoute({
    method: 'post',
    path: '/infrastructure/maintenance-logs',
    summary: 'Log maintenance work',
    tags,
    access: write,
    body: maintenanceLogInputSchema,
    async handler({ deps, body, meta, session }) {
      const id = await inTransaction(deps.db, (tx) =>
        saveMaintenanceLog(tx, null, body, { userId: session().user.id, meta }),
      );
      return { data: { id }, status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/infrastructure/maintenance-logs/:id',
    summary: 'Edit a maintenance log entry',
    tags,
    access: write,
    params: idParams,
    body: maintenanceLogInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveMaintenanceLog(tx, params.id, body, { userId: session().user.id, meta }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/infrastructure/maintenance-logs/:id',
    summary: 'Delete a maintenance log entry',
    tags,
    access: write,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        deleteMaintenanceLog(tx, params.id, { userId: session().user.id, meta }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/infrastructure/expiring',
    summary: 'Expiry registry: assets expiring within N days, plus anything expired',
    tags,
    access: read,
    query: expiringQuerySchema,
    async handler({ deps, query }) {
      return {
        data: await expiringAssets(
          deps.db,
          query.days,
          query.type,
          query.includeCancelled === 'true',
        ),
      };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/infrastructure/reminder-settings',
    summary: 'Reminder windows in days before expiry',
    tags,
    access: read,
    async handler({ deps }) {
      return { data: { days: await reminderDays(deps.db) } };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/infrastructure/reminder-settings',
    summary: 'Change reminder windows',
    tags,
    access: write,
    body: reminderSettingsSchema,
    async handler({ deps, body, meta, session }) {
      return {
        data: {
          days: await inTransaction(deps.db, (tx) =>
            setReminderDays(tx, body.days, { userId: session().user.id, meta }),
          ),
        },
      };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/infrastructure/reminders/run',
    summary: 'Run the expiry reminder job now (idempotent)',
    tags,
    access: write,
    async handler({ deps }) {
      return {
        data: await runRecordedJob(deps.db, deps.logger, REMINDER_JOB, 'MANUAL', () =>
          runExpiryReminders(deps.db, businessToday()),
        ),
      };
    },
  }),
];
