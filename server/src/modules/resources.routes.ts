import {
  PERMISSIONS,
  documentStatusQuerySchema,
  isoDateSchema,
  purchaseOrderInputSchema,
  type Permission,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute, type RequestMeta } from '../http/route.js';
import { inTransaction } from '../lib/transactions.js';
import type { AuthContext } from '../types/express.js';
import {
  billFromOrder,
  getPurchaseOrder,
  listPurchaseOrders,
  savePurchaseOrder,
  setPurchaseOrderStatus,
} from './purchasing/purchase-orders.service.js';

const P = PERMISSIONS;
const id = z.object({ id: z.uuid() });
const perm = (permission: Permission) => ({ kind: 'permission', permission }) as const;
const actorOf = (auth: AuthContext, meta: RequestMeta) => ({ userId: auth.user.id, meta });

// ── Purchase orders ─────────────────────────────────────────────────────────
const po = ['Purchase orders'];
export const resourceRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/purchase-orders',
    summary: 'Purchase orders with billed, paid and remaining amounts',
    tags: po,
    access: perm(P.PURCHASES_READ),
    query: documentStatusQuerySchema,
    async handler({ deps, query }) {
      return listPurchaseOrders(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/purchase-orders/:id',
    summary: 'Purchase order with lines and bills',
    tags: po,
    access: perm(P.PURCHASES_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getPurchaseOrder(deps.db, params.id) };
    },
  }),
  ...(['post', 'put'] as const).map((method) =>
    defineRoute({
      method,
      path: method === 'post' ? '/purchase-orders' : '/purchase-orders/:id',
      summary:
        method === 'post' ? 'Create a purchase order (draft)' : 'Edit a draft purchase order',
      tags: po,
      access: perm(P.PURCHASES_WRITE),
      params: method === 'post' ? z.object({}) : id,
      body: purchaseOrderInputSchema,
      async handler({ deps, body, params, meta, session }) {
        const target = 'id' in params ? (params.id as string) : null;
        const poId = await inTransaction(deps.db, (tx) =>
          savePurchaseOrder(tx, target, body, actorOf(session(), meta)),
        );
        return {
          data: await getPurchaseOrder(deps.db, poId),
          status: method === 'post' ? 201 : 200,
        };
      },
    }),
  ),
  defineRoute({
    method: 'post',
    path: '/purchase-orders/:id/status',
    summary: 'Issue, close or cancel (no posting)',
    tags: po,
    access: perm(P.PURCHASES_WRITE),
    params: id,
    body: z.object({ status: z.enum(['ISSUED', 'CLOSED', 'CANCELLED']) }),
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        setPurchaseOrderStatus(tx, params.id, body.status, actorOf(session(), meta)),
      );
      return { data: await getPurchaseOrder(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/purchase-orders/:id/bill',
    summary: 'Create a draft vendor bill from the order',
    tags: po,
    access: perm(P.PURCHASES_WRITE),
    params: id,
    body: z.object({
      vendorBillNumber: z
        .string()
        .trim()
        .min(1, { error: "Enter the vendor's bill number" })
        .max(50),
      billDate: isoDateSchema,
      dueDate: isoDateSchema,
    }),
    async handler({ deps, body, params, meta, session }) {
      const billId = await inTransaction(deps.db, (tx) =>
        billFromOrder(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: { billId }, status: 201 };
    },
  }),
];
