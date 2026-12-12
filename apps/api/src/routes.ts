import type { AnyRoute } from './http/route.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { ledgerRoutes } from './modules/ledger/ledger.routes.js';
import { bankingRoutes } from './modules/banking/banking.routes.js';
import { partyRoutes } from './modules/parties/parties.routes.js';
import { paymentRoutes } from './modules/payments/payments.routes.js';
import { billRoutes } from './modules/purchasing/bills.routes.js';
import { reportRoutes } from './modules/reports/reports.routes.js';
import { invoiceRoutes } from './modules/sales/invoices.routes.js';
import { attachmentRoutes } from './modules/attachments/attachments.routes.js';
import { infrastructureRoutes } from './modules/infrastructure/infrastructure.routes.js';
import { notificationRoutes } from './modules/notifications/notifications.routes.js';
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
  ...partyRoutes,
  ...invoiceRoutes,
  ...billRoutes,
  ...paymentRoutes,
  ...bankingRoutes,
  ...reportRoutes,
  ...infrastructureRoutes,
  ...notificationRoutes,
  ...attachmentRoutes,
];

/** The only routes allowed to be public. Adding to this list needs a security review. */
export const PUBLIC_ROUTE_ALLOWLIST: readonly string[] = [
  'GET /health',
  'GET /ready',
  'POST /auth/login',
];
