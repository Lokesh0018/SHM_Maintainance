import {
  PERMISSIONS,
  batchInputSchema,
  batchListQuerySchema,
  campaignInputSchema,
  clientFundInputSchema,
  courseInputSchema,
  enrollmentInputSchema,
  enrollmentStatusSchema,
  feeInvoiceSchema,
  installmentPlanSchema,
  institutionInputSchema,
  isoDateSchema,
  marketingContractInputSchema,
  marketingListQuerySchema,
  voidSchema,
  type Permission,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute, type RequestMeta } from '../http/route.js';
import { Errors } from '../lib/errors.js';
import { inTransaction } from '../lib/transactions.js';
import type { AuthContext } from '../types/express.js';
import {
  clientFundsReconciliation,
  createMarketingContract,
  getMarketingContract,
  issueFeeInvoice,
  listMarketingContracts,
  recordClientFund,
  saveCampaign,
  updateMarketingContract,
  voidClientFund,
} from './marketing/marketing.service.js';
import {
  enroll,
  getBatch,
  invoiceInstallment,
  listBatches,
  listInstitutions,
  reschedule,
  saveBatch,
  saveCourse,
  saveInstitution,
  searchStudents,
  setEnrollmentStatus,
} from './training/training.service.js';

const id = z.object({ id: z.uuid() });
const idChild = z.object({ id: z.uuid(), childId: z.uuid() });
const P = PERMISSIONS;
const perm = (permission: Permission) => ({ kind: 'permission', permission }) as const;

/** Posting from an operational module also needs the finance permission for that posting. */
function also(auth: AuthContext, permission: Permission): void {
  if (!auth.user.permissions.includes(permission))
    throw Errors.forbidden(`This also needs the ${permission} permission.`);
}
const actorOf = (auth: AuthContext, meta: RequestMeta) => ({ userId: auth.user.id, meta });

// ── Digital marketing ───────────────────────────────────────────────────────
const mktTags = ['Marketing'];
const marketingRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/marketing/contracts',
    summary: 'Marketing contracts: service fees and client ad funds kept apart',
    tags: mktTags,
    access: perm(P.MARKETING_READ),
    query: marketingListQuerySchema,
    async handler({ deps, query }) {
      return listMarketingContracts(deps.db, query);
    },
  }),
  defineRoute({
    method: 'post',
    path: '/marketing/contracts',
    summary: 'Create a marketing contract',
    tags: mktTags,
    access: perm(P.MARKETING_WRITE),
    body: marketingContractInputSchema,
    async handler({ deps, body, meta, session }) {
      const newId = await inTransaction(deps.db, (tx) =>
        createMarketingContract(tx, body, actorOf(session(), meta)),
      );
      return { data: await getMarketingContract(deps.db, newId), status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/marketing/contracts/:id',
    summary: 'Contract with campaigns, fee invoices, client fund ledger and costs',
    tags: mktTags,
    access: perm(P.MARKETING_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getMarketingContract(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/marketing/contracts/:id',
    summary: 'Update a marketing contract',
    tags: mktTags,
    access: perm(P.MARKETING_WRITE),
    params: id,
    body: marketingContractInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        updateMarketingContract(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getMarketingContract(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/marketing/contracts/:id/campaigns',
    summary: 'Add a campaign',
    tags: mktTags,
    access: perm(P.MARKETING_WRITE),
    params: id,
    body: campaignInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveCampaign(tx, params.id, null, body, actorOf(session(), meta)),
      );
      return { data: await getMarketingContract(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/marketing/contracts/:id/campaigns/:childId',
    summary: 'Update a campaign',
    tags: mktTags,
    access: perm(P.MARKETING_WRITE),
    params: idChild,
    body: campaignInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveCampaign(tx, params.id, params.childId, body, actorOf(session(), meta)),
      );
      return { data: await getMarketingContract(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/marketing/contracts/:id/fee-invoices',
    summary: 'Invoice the service fee (company revenue; needs sales:post)',
    tags: mktTags,
    access: perm(P.MARKETING_WRITE),
    params: id,
    body: feeInvoiceSchema,
    async handler({ deps, body, params, meta, session }) {
      also(session(), P.SALES_POST);
      const invoiceId = await inTransaction(deps.db, (tx) =>
        issueFeeInvoice(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: { invoiceId }, status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/marketing/contracts/:id/client-funds',
    summary: 'Record client ad money received, spent or refunded (liability; needs payments:write)',
    tags: mktTags,
    access: perm(P.MARKETING_WRITE),
    params: id,
    body: clientFundInputSchema,
    async handler({ deps, body, params, meta, session }) {
      also(session(), P.PAYMENTS_WRITE);
      await inTransaction(deps.db, (tx) =>
        recordClientFund(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getMarketingContract(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/marketing/client-funds/:id/void',
    summary: 'Void a client fund transaction (exact reversal)',
    tags: mktTags,
    access: perm(P.MARKETING_WRITE),
    params: id,
    body: voidSchema,
    async handler({ deps, body, params, meta, session }) {
      also(session(), P.PAYMENTS_WRITE);
      const contractId = await inTransaction(deps.db, (tx) =>
        voidClientFund(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getMarketingContract(deps.db, contractId) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/marketing/client-funds/reconciliation',
    summary: 'Client Funds Held ledger balance vs the sum of contract balances',
    tags: mktTags,
    access: perm(P.MARKETING_READ),
    async handler({ deps }) {
      return { data: await clientFundsReconciliation(deps.db) };
    },
  }),
];

// ── Training ───────────────────────────────────────────────────────────────
const trTags = ['Training'];
const trainingRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/training/institutions',
    summary: 'Institutions with their courses',
    tags: trTags,
    access: perm(P.TRAINING_READ),
    async handler({ deps }) {
      return { data: await listInstitutions(deps.db) };
    },
  }),
  ...(['post', 'put'] as const).map((method) =>
    defineRoute({
      method,
      path: method === 'post' ? '/training/institutions' : '/training/institutions/:id',
      summary: method === 'post' ? 'Add an institution' : 'Update an institution',
      tags: trTags,
      access: perm(P.TRAINING_WRITE),
      params: method === 'post' ? z.object({}) : id,
      body: institutionInputSchema,
      async handler({ deps, body, params, meta, session }) {
        const target = 'id' in params ? (params.id as string) : null;
        const newId = await inTransaction(deps.db, (tx) =>
          saveInstitution(tx, target, body, actorOf(session(), meta)),
        );
        return { data: { id: newId }, status: method === 'post' ? 201 : 200 };
      },
    }),
  ),
  ...(['post', 'put'] as const).map((method) =>
    defineRoute({
      method,
      path: method === 'post' ? '/training/courses' : '/training/courses/:id',
      summary: method === 'post' ? 'Add a course' : 'Update a course',
      tags: trTags,
      access: perm(P.TRAINING_WRITE),
      params: method === 'post' ? z.object({}) : id,
      body: courseInputSchema,
      async handler({ deps, body, params, meta, session }) {
        const target = 'id' in params ? (params.id as string) : null;
        const newId = await inTransaction(deps.db, (tx) =>
          saveCourse(tx, target, body, actorOf(session(), meta)),
        );
        return { data: { id: newId }, status: method === 'post' ? 201 : 200 };
      },
    }),
  ),
  defineRoute({
    method: 'get',
    path: '/training/batches',
    summary: 'Batches with enrolment, fee and profitability figures',
    tags: trTags,
    access: perm(P.TRAINING_READ),
    query: batchListQuerySchema,
    async handler({ deps, query }) {
      return listBatches(deps.db, query);
    },
  }),
  ...(['post', 'put'] as const).map((method) =>
    defineRoute({
      method,
      path: method === 'post' ? '/training/batches' : '/training/batches/:id',
      summary: method === 'post' ? 'Create a batch' : 'Update a batch',
      tags: trTags,
      access: perm(P.TRAINING_WRITE),
      params: method === 'post' ? z.object({}) : id,
      body: batchInputSchema,
      async handler({ deps, body, params, meta, session }) {
        const target = 'id' in params ? (params.id as string) : null;
        const newId = await inTransaction(deps.db, (tx) =>
          saveBatch(tx, target, body, actorOf(session(), meta)),
        );
        return { data: await getBatch(deps.db, newId), status: method === 'post' ? 201 : 200 };
      },
    }),
  ),
  defineRoute({
    method: 'get',
    path: '/training/batches/:id',
    summary: 'Batch with enrolments, installments, costs and figures',
    tags: trTags,
    access: perm(P.TRAINING_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getBatch(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/training/batches/:id/enrollments',
    summary: 'Enrol a new or existing student with an installment plan',
    tags: trTags,
    access: perm(P.TRAINING_WRITE),
    params: id,
    body: enrollmentInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) => enroll(tx, params.id, body, actorOf(session(), meta)));
      return { data: await getBatch(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/training/enrollments/:id/installments',
    summary: 'Replace the installments not yet invoiced (must add up to the remaining fee)',
    tags: trTags,
    access: perm(P.TRAINING_WRITE),
    params: id,
    body: z.object({ installments: z.array(installmentPlanSchema).max(24) }),
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        reschedule(tx, params.id, body.installments, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/training/enrollments/:id/status',
    summary: 'Mark an enrolment active, completed or dropped',
    tags: trTags,
    access: perm(P.TRAINING_WRITE),
    params: id,
    body: enrollmentStatusSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        setEnrollmentStatus(tx, params.id, body.status, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/training/installments/:id/invoice',
    summary: "Invoice an installment to the student's billing record (needs sales:post)",
    tags: trTags,
    access: perm(P.TRAINING_WRITE),
    params: id,
    body: z.object({ issueDate: isoDateSchema }),
    async handler({ deps, body, params, meta, session }) {
      also(session(), P.SALES_POST);
      const invoiceId = await inTransaction(deps.db, (tx) =>
        invoiceInstallment(tx, params.id, body.issueDate, actorOf(session(), meta)),
      );
      return { data: { invoiceId }, status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/training/students',
    summary: 'Find students by name, phone or email',
    tags: trTags,
    access: perm(P.TRAINING_READ),
    query: z.object({ q: z.string().trim().max(100).default('') }),
    async handler({ deps, query }) {
      return { data: await searchStudents(deps.db, query.q) };
    },
  }),
];

export const operationsRoutes: AnyRoute[] = [...marketingRoutes, ...trainingRoutes];
