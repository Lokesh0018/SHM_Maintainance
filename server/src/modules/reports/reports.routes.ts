import {
  PERMISSIONS,
  asOfQuerySchema,
  businessToday,
  dateRangeQuerySchema,
} from '@businessos/shared';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { ageing, dashboard } from './reports.service.js';

const access = { kind: 'permission', permission: PERMISSIONS.REPORTS_READ } as const;
const tags = ['Reports'];

export const reportRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/dashboard/overview',
    summary: 'Financial dashboard for a period (all figures from the posted ledger)',
    tags: ['Dashboard'],
    access,
    query: dateRangeQuerySchema,
    async handler({ deps, query }) {
      return { data: await dashboard(deps.db, query.from, query.to, businessToday()) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/reports/receivables',
    summary: 'Receivables ageing as of a date, reconciled to the ledger',
    tags,
    access,
    query: asOfQuerySchema,
    async handler({ deps, query }) {
      return { data: await ageing(deps.db, 'RECEIVABLES', query.asOf) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/reports/payables',
    summary: 'Payables ageing as of a date, reconciled to the ledger',
    tags,
    access,
    query: asOfQuerySchema,
    async handler({ deps, query }) {
      return { data: await ageing(deps.db, 'PAYABLES', query.asOf) };
    },
  }),
];
