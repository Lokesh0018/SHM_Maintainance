import type { Prisma } from '../../src/generated/prisma/client.js';

/**
 * Test-data cleanup: users who own business records cannot be deleted (foreign keys restrict it,
 * by design, so history stays attributable). This filter selects users with no such records.
 * Typed against Prisma, so a missing or renamed relation is a compile error.
 */
export const USER_HAS_NO_HISTORY = {
  journalsCreated: { none: {} },
  journalsPosted: { none: {} },
  periodsClosed: { none: {} },
  fundTransfers: { none: {} },
  invoices: { none: {} },
  vendorBills: { none: {} },
  payments: { none: {} },
  credentialRefs: { none: {} },
  maintenanceLogs: { none: {} },
  renewalEvents: { none: {} },
  attachments: { none: {} },
  contracts: { none: {} },
  contractEvents: { none: {} },
  subscriptions: { none: {} },
  revenueAdjustments: { none: {} },
  clientFundTxns: { none: {} },
  leadActivities: { none: {} },
} satisfies Prisma.UserWhereInput;
