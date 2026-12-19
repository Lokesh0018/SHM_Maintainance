import type { AnyRoute } from './http/route.js';
import { amcRoutes } from './modules/amc/amc.routes.js';
import { razorpayRoutes } from './modules/razorpay/razorpay.routes.js';
import { phase8Routes } from './modules/phase8.routes.js';
import { resourceRoutes } from './modules/resources.routes.js';
import { costRoutes } from './modules/costs/costs.routes.js';
import { operationsRoutes } from './modules/operations.routes.js';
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
import { voucherRoutes } from './modules/vouchers/vouchers.routes.js';

/** Every /api/v1 route. The OpenAPI document and the route-security test are built from this list. */
export const allRoutes: readonly AnyRoute[] = [
  ...healthRoutes,
  ...authRoutes,
  ...systemRoutes,
  ...settingsRoutes,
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
  ...amcRoutes,
  ...razorpayRoutes,
  ...costRoutes,
  ...operationsRoutes,
  ...resourceRoutes,
  ...phase8Routes,
  ...voucherRoutes,
];

/**
 * The only routes allowed to be public. Adding to this list needs a security review.
 * (POST /webhooks/razorpay is outside the registry: raw body, authenticated by HMAC signature.)
 */
export const PUBLIC_ROUTE_ALLOWLIST: readonly string[] = [
  'GET /health',
  'GET /ready',
  'POST /auth/login',
  // Payment voucher PDF for the payee: read-only, found only by a 192-bit random token (2026-12-19).
  'GET /public/vouchers/:token/pdf',
];
