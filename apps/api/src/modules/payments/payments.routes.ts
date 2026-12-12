import {
  PERMISSIONS,
  applyAdvanceSchema,
  paymentInputSchema,
  paymentListQuerySchema,
  voidSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import {
  applyAdvance,
  getPayment,
  listPayments,
  recordPayment,
  voidPayment,
} from './payments.service.js';

const idParams = z.object({ id: z.uuid() });
const tags = ['Payments'];

export const paymentRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/payments',
    summary: 'Receipts and vendor payments',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PAYMENTS_READ },
    query: paymentListQuerySchema,
    async handler({ deps, query }) {
      return listPayments(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/payments/:id',
    summary: 'Payment with allocations',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PAYMENTS_READ },
    params: idParams,
    async handler({ deps, params }) {
      return { data: await getPayment(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/payments',
    summary: 'Record a receipt or vendor payment with optional allocations',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PAYMENTS_WRITE },
    body: paymentInputSchema,
    async handler({ deps, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      const id = await inTransaction(deps.db, (tx) => recordPayment(tx, body, actor));
      return { data: await getPayment(deps.db, id), status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/payments/:id/allocations',
    summary: 'Apply an unallocated balance (advance) to open documents',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PAYMENTS_WRITE },
    params: idParams,
    body: applyAdvanceSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => applyAdvance(tx, params.id, body, actor));
      return { data: await getPayment(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/payments/:id/void',
    summary: 'Void a payment (reverses postings and releases allocations)',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PAYMENTS_WRITE },
    params: idParams,
    body: voidSchema,
    async handler({ deps, params, body, meta, session }) {
      const actor = { userId: session().user.id, meta };
      await inTransaction(deps.db, (tx) => voidPayment(tx, params.id, body, actor));
      return { data: await getPayment(deps.db, params.id) };
    },
  }),
];
