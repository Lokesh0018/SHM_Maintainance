import {
  PERMISSIONS,
  documentListQuerySchema,
  invoiceDraftSchema,
  voidSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import {
  createInvoiceDraft,
  deleteInvoiceDraft,
  getInvoice,
  issueInvoice,
  listInvoices,
  updateInvoiceDraft,
  voidInvoice,
} from './invoices.service.js';

const idParams = z.object({ id: z.uuid() });
const tags = ['Invoices'];

export const invoiceRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/invoices',
    summary: 'Invoices (filters: status, partyId, from, to, open, q)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.SALES_READ },
    query: documentListQuerySchema,
    async handler({ deps, query }) {
      return listInvoices(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/invoices/:id',
    summary: 'Invoice with lines and payment allocations',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.SALES_READ },
    params: idParams,
    async handler({ deps, params }) {
      return { data: await getInvoice(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/invoices',
    summary: 'Create a draft invoice',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.SALES_WRITE },
    body: invoiceDraftSchema,
    async handler({ deps, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      const id = await inTransaction(deps.db, (tx) => createInvoiceDraft(tx, body, actor));
      return { data: await getInvoice(deps.db, id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/invoices/:id',
    summary: 'Replace a draft invoice',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.SALES_WRITE },
    params: idParams,
    body: invoiceDraftSchema,
    async handler({ deps, body, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => updateInvoiceDraft(tx, params.id, body, actor));
      return { data: await getInvoice(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/invoices/:id',
    summary: 'Delete a draft invoice',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.SALES_WRITE },
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => deleteInvoiceDraft(tx, params.id, actor));
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/invoices/:id/issue',
    summary: 'Issue an invoice (assigns the number and posts to the ledger)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.SALES_POST },
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => issueInvoice(tx, params.id, actor));
      return { data: await getInvoice(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/invoices/:id/void',
    summary: 'Cancel an unpaid issued invoice (posts a reversal)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.SALES_POST },
    params: idParams,
    body: voidSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => voidInvoice(tx, params.id, body, actor));
      return { data: await getInvoice(deps.db, params.id) };
    },
  }),
];
