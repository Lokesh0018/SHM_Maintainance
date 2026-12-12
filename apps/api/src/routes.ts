import type { AnyRoute } from './http/route.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { ledgerRoutes } from './modules/ledger/ledger.routes.js';
import { settingsRoutes } from './modules/settings/settings.routes.js';
import { systemRoutes } from './modules/system/system.routes.js';

/** Every /api/v1 route. The OpenAPI document and the route-security test are built from this list. */
export const allRoutes: readonly AnyRoute[] = [
  ...healthRoutes,
  ...authRoutes,
  ...systemRoutes,
  ...settingsRoutes,
  ...auditRoutes,
  ...ledgerRoutes,
];

/** The only routes allowed to be public. Adding to this list needs a security review. */
export const PUBLIC_ROUTE_ALLOWLIST: readonly string[] = [
  'GET /health',
  'GET /ready',
  'POST /auth/login',
];
