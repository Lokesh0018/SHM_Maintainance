import { PERMISSIONS } from '@businessos/shared';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { listAccounts } from './accounts.service.js';

const tags = ['Ledger'];

export const ledgerRoutes: AnyRoute[] = [
  // ── Accounts ──────────────────────────────────────────────────────────
  defineRoute({
    method: 'get',
    path: '/ledger/accounts',
    summary: 'Chart of accounts (flat, ordered by code)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_READ },
    async handler({ deps }) {
      return { data: await listAccounts(deps.db) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/ledger/verticals',
    summary: 'Business verticals (revenue reporting dimension)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_READ },
    async handler({ deps }) {
      const rows = await deps.db.businessVertical.findMany({ orderBy: { name: 'asc' } });
      return {
        data: rows.map((v) => ({
          id: v.id,
          key: v.key,
          name: v.name,
          revenueAccountId: v.revenueAccountId,
          isActive: v.isActive,
        })),
      };
    },
  }),
];
