import { PERMISSIONS, bankAccountInputSchema, bankAccountUpdateSchema } from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import { createBankAccount, listBankAccounts, updateBankAccount } from './banking.service.js';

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
];
