import {
  PERMISSIONS,
  businessToday,
  createAccountSchema,
  dateRangeQuerySchema,
  financialYearOf,
  generalLedgerQuerySchema,
  journalDraftSchema,
  journalListQuerySchema,
  periodActionSchema,
  periodListQuerySchema,
  reverseJournalSchema,
  updateAccountSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { AppError, Errors } from '../../lib/errors.js';
import { inTransaction } from '../../lib/transactions.js';
import { recordAudit } from '../audit/audit.service.js';
import { createAccount, listAccounts, updateAccount } from './accounts.service.js';
import { getJournal, listJournals } from './journals.service.js';
import { ensureFiscalYearPeriods, periodToDto } from './periods.service.js';
import {
  createManualDraft,
  deleteManualDraft,
  postDraft,
  reverseEntry,
  updateManualDraft,
} from './posting.service.js';
import { generalLedger, trialBalance } from './reports.service.js';

const idParams = z.object({ id: z.uuid() });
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
    method: 'post',
    path: '/ledger/accounts',
    summary: 'Create an account',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_ACCOUNTS_MANAGE },
    body: createAccountSchema,
    async handler({ deps, body, meta, session }) {
      const actor = session();
      const data = await inTransaction(deps.db, (tx) =>
        createAccount(tx, body, actor.user.id, meta),
      );
      return { data, status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/ledger/accounts/:id',
    summary: 'Update an account',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_ACCOUNTS_MANAGE },
    params: idParams,
    body: updateAccountSchema,
    async handler({ deps, body, params, meta, session }) {
      const actor = session();
      return {
        data: await inTransaction(deps.db, (tx) =>
          updateAccount(tx, params.id, body, actor.user.id, meta),
        ),
      };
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

  // ── Journals ──────────────────────────────────────────────────────────
  defineRoute({
    method: 'get',
    path: '/ledger/journals',
    summary: 'Journal entries (newest first)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_READ },
    query: journalListQuerySchema,
    async handler({ deps, query }) {
      return listJournals(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/ledger/journals/:id',
    summary: 'Journal entry with lines',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_READ },
    params: idParams,
    async handler({ deps, params }) {
      return { data: await getJournal(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/ledger/journals',
    summary: 'Create a manual journal draft',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.JOURNALS_WRITE },
    body: journalDraftSchema,
    async handler({ deps, body, meta, session }) {
      const actor = session();
      const id = await inTransaction(deps.db, (tx) =>
        createManualDraft(tx, body, { userId: actor.user.id, meta }),
      );
      return { data: await getJournal(deps.db, id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/ledger/journals/:id',
    summary: 'Replace a manual journal draft',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.JOURNALS_WRITE },
    params: idParams,
    body: journalDraftSchema,
    async handler({ deps, body, params, meta, session }) {
      const actor = session();
      await inTransaction(deps.db, (tx) =>
        updateManualDraft(tx, params.id, body, { userId: actor.user.id, meta }),
      );
      return { data: await getJournal(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/ledger/journals/:id',
    summary: 'Delete a manual journal draft (posted entries cannot be deleted)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.JOURNALS_WRITE },
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = session();
      await inTransaction(deps.db, (tx) =>
        deleteManualDraft(tx, params.id, { userId: actor.user.id, meta }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/ledger/journals/:id/post',
    summary: 'Post a draft to the ledger (irreversible except by reversal)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.JOURNALS_POST },
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = session();
      await inTransaction(deps.db, (tx) =>
        postDraft(tx, params.id, { userId: actor.user.id, meta }),
      );
      return { data: await getJournal(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/ledger/journals/:id/reverse',
    summary: 'Reverse a posted entry with an exact mirror entry',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.JOURNALS_REVERSE },
    params: idParams,
    body: reverseJournalSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = session();
      const reversal = await inTransaction(deps.db, (tx) =>
        reverseEntry(tx, params.id, body, { userId: actor.user.id, meta }),
      );
      return { data: await getJournal(deps.db, reversal.id), status: 201 };
    },
  }),

  // ── Periods ───────────────────────────────────────────────────────────
  defineRoute({
    method: 'get',
    path: '/ledger/periods',
    summary: 'Accounting periods of a financial year (default: current)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_READ },
    query: periodListQuerySchema,
    async handler({ deps, query }) {
      const fy = query.fiscalYear ?? financialYearOf(businessToday()).label;
      const anyDate = `${fy.slice(0, 4)}-04-01`;
      await inTransaction(deps.db, (tx) => ensureFiscalYearPeriods(tx, anyDate));
      const rows = await deps.db.accountingPeriod.findMany({
        where: { fiscalYear: fy },
        orderBy: { startDate: 'asc' },
      });
      return { data: rows.map(periodToDto) };
    },
  }),
  ...(['close', 'reopen'] as const).map((action) =>
    defineRoute({
      method: 'post',
      path: `/ledger/periods/:id/${action}`,
      summary:
        action === 'close' ? 'Close a period (no further postings)' : 'Reopen a closed period',
      tags,
      access: { kind: 'permission', permission: PERMISSIONS.PERIODS_MANAGE },
      params: idParams,
      body: periodActionSchema,
      async handler({ deps, params, body, meta, session }) {
        const actor = session();
        const updated = await inTransaction(deps.db, async (tx) => {
          // Exclusive lock: waits for in-flight postings that hold a shared lock on this period.
          await tx.$queryRaw`SELECT id FROM accounting_periods WHERE id = ${params.id} FOR UPDATE`;
          const period = await tx.accountingPeriod.findUnique({ where: { id: params.id } });
          if (!period) throw Errors.notFound('Accounting period');
          const target = action === 'close' ? 'CLOSED' : 'OPEN';
          if (period.status === target)
            throw new AppError(409, 'CONFLICT', `The period is already ${target.toLowerCase()}.`);
          const next = await tx.accountingPeriod.update({
            where: { id: params.id },
            data:
              action === 'close'
                ? { status: 'CLOSED', closedAt: new Date(), closedById: actor.user.id }
                : { status: 'OPEN', closedAt: null, closedById: null },
          });
          await recordAudit(
            tx,
            {
              actorUserId: actor.user.id,
              action: `ledger.period_${action === 'close' ? 'closed' : 'reopened'}`,
              entityType: 'accounting_period',
              entityId: period.id,
              metadata: { period: period.name, reason: body.reason },
            },
            meta,
          );
          return next;
        });
        return { data: periodToDto(updated) };
      },
    }),
  ),

  // ── Reports ───────────────────────────────────────────────────────────
  defineRoute({
    method: 'get',
    path: '/ledger/trial-balance',
    summary: 'Trial balance for a date range (posted entries only)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_READ },
    query: dateRangeQuerySchema,
    async handler({ deps, query }) {
      return { data: await trialBalance(deps.db, query.from, query.to) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/ledger/general-ledger',
    summary: 'General ledger for one account with running balance',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.LEDGER_READ },
    query: generalLedgerQuerySchema,
    async handler({ deps, query }) {
      return { data: await generalLedger(deps.db, query.accountId, query.from, query.to) };
    },
  }),
];
