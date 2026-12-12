import {
  PERMISSIONS,
  bankAccountInputSchema,
  bankAccountUpdateSchema,
  matchSchema,
  paginationQuerySchema,
  reconciliationQuerySchema,
  statementLineInputSchema,
  statementListQuerySchema,
  transferInputSchema,
  voidSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import {
  addStatementLine,
  createBankAccount,
  createTransfer,
  deleteStatementLine,
  listBankAccounts,
  listStatementLines,
  listTransfers,
  matchStatementLine,
  reconciliation,
  unmatchStatementLine,
  updateBankAccount,
  voidTransfer,
} from './banking.service.js';

const idParams = z.object({ id: z.uuid() });
const tags = ['Banking'];
const read = { kind: 'permission', permission: PERMISSIONS.BANKING_READ } as const;
const write = { kind: 'permission', permission: PERMISSIONS.BANKING_WRITE } as const;

export const bankingRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/bank-accounts',
    summary: 'Bank and cash accounts with ledger balances',
    tags,
    access: read,
    async handler({ deps }) {
      return { data: await listBankAccounts(deps.db) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/bank-accounts',
    summary: 'Create a bank or cash account (optional opening balance)',
    tags,
    access: write,
    body: bankAccountInputSchema,
    async handler({ deps, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      const id = await inTransaction(deps.db, (tx) => createBankAccount(tx, body, actor));
      return { data: (await listBankAccounts(deps.db)).find((b) => b.id === id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/bank-accounts/:id',
    summary: 'Update bank account details',
    tags,
    access: write,
    params: idParams,
    body: bankAccountUpdateSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => updateBankAccount(tx, params.id, body, actor));
      return { data: (await listBankAccounts(deps.db)).find((b) => b.id === params.id) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/transfers',
    summary: 'Transfers between own accounts',
    tags,
    access: read,
    query: paginationQuerySchema,
    async handler({ deps, query }) {
      return listTransfers(deps.db, query.page, query.pageSize);
    },
  }),
  defineRoute({
    method: 'post',
    path: '/transfers',
    summary: 'Transfer money between own accounts (no income or expense)',
    tags,
    access: write,
    body: transferInputSchema,
    async handler({ deps, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => createTransfer(tx, body, actor));
      return { data: (await listTransfers(deps.db, 1, 1)).data[0], status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/transfers/:id/void',
    summary: 'Void a transfer (posts a reversal)',
    tags,
    access: write,
    params: idParams,
    body: voidSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => voidTransfer(tx, params.id, body, actor));
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/bank-accounts/:id/statement-lines',
    summary: 'Statement lines for a bank account',
    tags,
    access: read,
    params: idParams,
    query: statementListQuerySchema,
    async handler({ deps, params, query }) {
      return { data: await listStatementLines(deps.db, params.id, query.unmatched === 'true') };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/bank-accounts/:id/statement-lines',
    summary: 'Add a statement line (signed amount)',
    tags,
    access: write,
    params: idParams,
    body: statementLineInputSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      const id = await inTransaction(deps.db, (tx) => addStatementLine(tx, params.id, body, actor));
      return { data: { id }, status: 201 };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/statement-lines/:id',
    summary: 'Delete an unmatched statement line',
    tags,
    access: write,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => deleteStatementLine(tx, params.id, actor));
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/statement-lines/:id/match',
    summary: 'Match a statement line to a ledger line with the same amount',
    tags,
    access: write,
    params: idParams,
    body: matchSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) =>
        matchStatementLine(tx, params.id, body.journalLineId, actor),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/statement-lines/:id/unmatch',
    summary: 'Remove a statement match',
    tags,
    access: write,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => unmatchStatementLine(tx, params.id, actor));
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/bank-accounts/:id/reconciliation',
    summary: 'Reconciliation view: ledger balance, statement total, unmatched items',
    tags,
    access: read,
    params: idParams,
    query: reconciliationQuerySchema,
    async handler({ deps, params, query }) {
      return { data: await reconciliation(deps.db, params.id, query.asOf) };
    },
  }),
];
