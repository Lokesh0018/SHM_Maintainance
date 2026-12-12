import { PERMISSIONS, businessToday, financialYearOf, type SystemStatus } from '@businessos/shared';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { pingDatabase } from '../health/health.routes.js';

export const APP_VERSION = '0.1.0';

export const systemRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/system/status',
    summary: 'Detailed system status for administrators',
    tags: ['System'],
    access: { kind: 'permission', permission: PERMISSIONS.SYSTEM_STATUS_READ },
    async handler({ deps }) {
      const latencyMs = await pingDatabase(deps.db);
      const now = new Date();
      const today = businessToday(now);
      const status: SystemStatus = {
        api: {
          status: 'ok',
          version: APP_VERSION,
          environment: deps.env.NODE_ENV,
          uptimeSeconds: Math.round(process.uptime()),
        },
        database: { status: latencyMs === null ? 'error' : 'ok', latencyMs },
        serverTime: now.toISOString(),
        businessDate: today,
        financialYear: financialYearOf(today).label,
      };
      return { data: status };
    },
  }),
];
