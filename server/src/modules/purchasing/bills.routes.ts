import {
  PERMISSIONS,
  documentListQuerySchema,
  billDraftSchema,
  voidSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import {
  createBillDraft,
  deleteBillDraft,
  getBill,
  postBill,
  listBills,
  updateBillDraft,
  voidBill,
} from './bills.service.js';

const idParams = z.object({ id: z.uuid() });
const tags = ['Vendor bills'];

export const billRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/bills',
    summary: 'Vendor bills (filters: status, partyId, from, to, open, q)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_READ },
    query: documentListQuerySchema,
    async handler({ deps, query }) {
      return listBills(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/bills/:id',
    summary: 'Bill with lines and payment allocations',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_READ },
    params: idParams,
    async handler({ deps, params }) {
      return { data: await getBill(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/bills',
    summary: 'Create a draft bill',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_WRITE },
    body: billDraftSchema,
    async handler({ deps, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      const id = await inTransaction(deps.db, (tx) => createBillDraft(tx, body, actor));
      return { data: await getBill(deps.db, id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/bills/:id',
    summary: 'Replace a draft bill',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_WRITE },
    params: idParams,
    body: billDraftSchema,
    async handler({ deps, body, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => updateBillDraft(tx, params.id, body, actor));
      return { data: await getBill(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/bills/:id',
    summary: 'Delete a draft bill',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_WRITE },
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => deleteBillDraft(tx, params.id, actor));
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/bills/:id/post',
    summary: 'Record a bill (assigns the reference and posts to the ledger)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_POST },
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => postBill(tx, params.id, actor));
      return { data: await getBill(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/bills/:id/void',
    summary: 'Cancel an unpaid recorded bill (posts a reversal)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_POST },
    params: idParams,
    body: voidSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => voidBill(tx, params.id, body, actor));
      return { data: await getBill(deps.db, params.id) };
    },
  }),
];
