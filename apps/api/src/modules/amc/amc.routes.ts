import {
  PERMISSIONS,
  contractInputSchema,
  contractListQuerySchema,
  contractStatusChangeSchema,
  maintenancePlanInputSchema,
  subscriptionCancelSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import { m } from '../documents/document-lines.js';
import {
  cancelSubscription,
  createSubscription,
  syncSubscription,
} from '../razorpay/subscriptions.service.js';
import {
  billNextCycle,
  changeContractStatus,
  createContract,
  getContract,
  listContracts,
  listPlans,
  savePlan,
  subscriptionDto,
  updateContract,
} from './amc.service.js';

const idParams = z.object({ id: z.uuid() });
const read = { kind: 'permission', permission: PERMISSIONS.AMC_READ } as const;
const write = { kind: 'permission', permission: PERMISSIONS.AMC_WRITE } as const;
const bill = { kind: 'permission', permission: PERMISSIONS.AMC_BILL } as const;
const manageSubs = { kind: 'permission', permission: PERMISSIONS.SUBSCRIPTIONS_MANAGE } as const;
const tags = ['AMC'];

export const amcRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/maintenance/plans',
    summary: 'Maintenance plan catalogue',
    tags,
    access: read,
    async handler({ deps }) {
      return { data: await listPlans(deps.db) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/maintenance/plans',
    summary: 'Create a maintenance plan',
    tags,
    access: write,
    body: maintenancePlanInputSchema,
    async handler({ deps, body, meta, session }) {
      const id = await inTransaction(deps.db, (tx) =>
        savePlan(tx, null, body, { userId: session().user.id, meta }),
      );
      return { data: { id }, status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/maintenance/plans/:id',
    summary: 'Update a maintenance plan (existing contracts keep their agreed price)',
    tags,
    access: write,
    params: idParams,
    body: maintenancePlanInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        savePlan(tx, params.id, body, { userId: session().user.id, meta }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/maintenance/contracts',
    summary: 'Maintenance contracts',
    tags,
    access: read,
    query: contractListQuerySchema,
    async handler({ deps, query }) {
      return listContracts(deps.db, query);
    },
  }),
  defineRoute({
    method: 'post',
    path: '/maintenance/contracts',
    summary: 'Create a maintenance contract',
    tags,
    access: write,
    body: contractInputSchema,
    async handler({ deps, body, meta, session }) {
      const id = await inTransaction(deps.db, (tx) =>
        createContract(tx, body, { userId: session().user.id, meta }),
      );
      return { data: await getContract(deps.db, id), status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/maintenance/contracts/:id',
    summary: 'Contract with billing cycles, subscription, collected/outstanding and history',
    tags,
    access: read,
    params: idParams,
    async handler({ deps, params }) {
      return { data: await getContract(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/maintenance/contracts/:id',
    summary: 'Update a contract',
    tags,
    access: write,
    params: idParams,
    body: contractInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        updateContract(tx, params.id, body, { userId: session().user.id, meta }),
      );
      return { data: await getContract(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/maintenance/contracts/:id/status',
    summary: 'Pause, resume or cancel a contract (reason recorded in its history)',
    tags,
    access: write,
    params: idParams,
    body: contractStatusChangeSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        changeContractStatus(tx, params.id, body, { userId: session().user.id, meta }),
      );
      return { data: await getContract(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/maintenance/contracts/:id/bill',
    summary: 'Issue the invoice for the next billing cycle (manual billing)',
    tags,
    access: bill,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const invoiceId = await inTransaction(deps.db, (tx) =>
        billNextCycle(tx, params.id, { userId: session().user.id, meta }),
      );
      return { data: { invoiceId }, status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/maintenance/contracts/:id/subscription',
    summary: 'Create the Razorpay subscription; returns the customer authorisation link',
    tags,
    access: manageSubs,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      await createSubscription(deps.db, deps.razorpay, params.id, {
        userId: session().user.id,
        meta,
      });
      return { data: await getContract(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/subscriptions',
    summary: 'Razorpay subscriptions with their contracts',
    tags,
    access: read,
    async handler({ deps }) {
      const rows = await deps.db.subscription.findMany({
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: { contract: { include: { client: { select: { name: true } } } } },
      });
      return {
        data: rows.map((s) => ({
          ...subscriptionDto(s),
          contractId: s.contractId,
          contractNumber: s.contract.contractNumber,
          clientName: s.contract.client.name,
        })),
      };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/subscriptions/:id/sync',
    summary: 'Refresh a subscription from Razorpay (recovers missed webhooks)',
    tags,
    access: manageSubs,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      await syncSubscription(deps.db, deps.razorpay, params.id, {
        userId: session().user.id,
        meta,
      });
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/subscriptions/:id/cancel',
    summary: 'Cancel a Razorpay subscription (now or at the end of the current cycle)',
    tags,
    access: manageSubs,
    params: idParams,
    body: subscriptionCancelSchema,
    async handler({ deps, body, params, meta, session }) {
      await cancelSubscription(deps.db, deps.razorpay, params.id, body, {
        userId: session().user.id,
        meta,
      });
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/subscriptions/:id/payments',
    summary: 'Captured payments recorded for a subscription',
    tags,
    access: read,
    params: idParams,
    async handler({ deps, params }) {
      const rows = await deps.db.razorpayPayment.findMany({
        where: { subscriptionId: params.id },
        orderBy: { capturedAt: 'desc' },
        include: { payment: true, settlement: { select: { providerSettlementId: true } } },
      });
      return {
        data: rows.map((r) => ({
          providerPaymentId: r.providerPaymentId,
          paymentId: r.paymentId,
          paymentNumber: r.payment.paymentNumber,
          amount: m(r.amount),
          capturedAt: r.capturedAt.toISOString(),
          settlementId: r.settlement?.providerSettlementId ?? null,
        })),
      };
    },
  }),
];
