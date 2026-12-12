import {
  PERMISSIONS,
  gatewayEventQuerySchema,
  gatewaySettingsSchema,
  settlementFetchSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import { runRecordedJob } from '../jobs/job-runs.js';
import { listEvents, processDueEvents, retryEvent } from './events.service.js';
import {
  fetchSettlements,
  gatewayOverview,
  listSettlements,
  saveGatewaySettings,
} from './settlements.service.js';

const idParams = z.object({ id: z.uuid() });
const read = { kind: 'permission', permission: PERMISSIONS.GATEWAY_READ } as const;
const manage = { kind: 'permission', permission: PERMISSIONS.GATEWAY_MANAGE } as const;
const tags = ['Razorpay'];
export const WEBHOOK_JOB = 'razorpay.process_events';
export const SETTLEMENT_JOB = 'razorpay.fetch_settlements';

export const razorpayRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/razorpay/overview',
    summary: 'Configuration, clearing reconciliation, event queue and settlement status',
    tags,
    access: read,
    async handler({ deps }) {
      return { data: await gatewayOverview(deps.db, deps.razorpay, deps.env) };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/razorpay/settings',
    summary: 'Settlement bank account and GST-on-fee treatment',
    tags,
    access: manage,
    body: gatewaySettingsSchema,
    async handler({ deps, body, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveGatewaySettings(tx, body, { userId: session().user.id, meta }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/razorpay/events',
    summary: 'Received webhook events (payloads are never returned)',
    tags,
    access: read,
    query: gatewayEventQuerySchema,
    async handler({ deps, query }) {
      return listEvents(deps.db, query);
    },
  }),
  defineRoute({
    method: 'post',
    path: '/razorpay/events/:id/retry',
    summary: 'Queue a failed event for another attempt',
    tags,
    access: manage,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      await retryEvent(deps.db, params.id, { userId: session().user.id, meta });
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/razorpay/events/process',
    summary: 'Process due events now (the worker also does this continuously)',
    tags,
    access: manage,
    async handler({ deps }) {
      const result = await runRecordedJob(deps.db, deps.logger, WEBHOOK_JOB, 'MANUAL', () =>
        processDueEvents(deps.db, deps.logger),
      );
      return { data: result };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/razorpay/settlements',
    summary: 'Imported settlements with reconciliation problems',
    tags,
    access: read,
    async handler({ deps }) {
      return { data: await listSettlements(deps.db) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/razorpay/settlements/fetch',
    summary: 'Import and reconcile the settlement report for one day',
    tags,
    access: manage,
    body: settlementFetchSchema,
    async handler({ deps, body, meta, session }) {
      const result = await runRecordedJob(deps.db, deps.logger, SETTLEMENT_JOB, 'MANUAL', () =>
        fetchSettlements(deps.db, deps.razorpay, body.date, { userId: session().user.id, meta }),
      );
      return { data: result };
    },
  }),
];
