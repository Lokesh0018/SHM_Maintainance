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
  milestoneInputSchema,
  milestoneInvoiceSchema,
  projectInputSchema,
  projectListQuerySchema,
  projectTypeInputSchema,
  revenueAdjustmentSchema,
  teamMemberInputSchema,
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
  completeMilestone,
  createProject,
  deleteMilestone,
  deleteTeamMember,
  getProject,
  invoiceMilestone,
  listProjects,
  listProjectTypes,
  postRevenueAdjustment,
  saveMilestone,
  saveProjectType,
  saveTeamMember,
  updateProject,
} from './projects/projects.service.js';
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

// ── Industrial projects ─────────────────────────────────────────────────────
const projectTags = ['Projects'];
const projectRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/project-types',
    summary: 'Configurable project types',
    tags: projectTags,
    access: perm(P.PROJECTS_READ),
    async handler({ deps }) {
      return { data: await listProjectTypes(deps.db) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/project-types',
    summary: 'Add a project type',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    body: projectTypeInputSchema,
    async handler({ deps, body, meta, session }) {
      const newId = await inTransaction(deps.db, (tx) =>
        saveProjectType(tx, null, body, actorOf(session(), meta)),
      );
      return { data: { id: newId }, status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/project-types/:id',
    summary: 'Rename or retire a project type',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: id,
    body: projectTypeInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveProjectType(tx, params.id, body, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/projects',
    summary: 'Projects with contract, invoiced, collected, recognised, cost and margin',
    tags: projectTags,
    access: perm(P.PROJECTS_READ),
    query: projectListQuerySchema,
    async handler({ deps, query }) {
      return listProjects(deps.db, query);
    },
  }),
  defineRoute({
    method: 'post',
    path: '/projects',
    summary: 'Create a project (contract value is never posted)',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    body: projectInputSchema,
    async handler({ deps, body, meta, session }) {
      const newId = await inTransaction(deps.db, (tx) =>
        createProject(tx, body, actorOf(session(), meta)),
      );
      return { data: await getProject(deps.db, newId), status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/projects/:id',
    summary: 'Project with milestones, team, costs, adjustments and figures',
    tags: projectTags,
    access: perm(P.PROJECTS_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getProject(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/projects/:id',
    summary: 'Update a project',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: id,
    body: projectInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        updateProject(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getProject(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/projects/:id/milestones',
    summary: 'Add a milestone (milestones cannot exceed the contract value)',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: id,
    body: milestoneInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveMilestone(tx, params.id, null, body, actorOf(session(), meta)),
      );
      return { data: await getProject(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/projects/:id/milestones/:childId',
    summary: 'Edit a milestone that is not invoiced',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: idChild,
    body: milestoneInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveMilestone(tx, params.id, params.childId, body, actorOf(session(), meta)),
      );
      return { data: await getProject(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/projects/:id/milestones/:childId',
    summary: 'Remove a milestone that is not invoiced',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: idChild,
    async handler({ deps, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        deleteMilestone(tx, params.id, params.childId, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/projects/:id/milestones/:childId/complete',
    summary: 'Mark a milestone completed (or reopen it with null)',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: idChild,
    body: z.object({ completedOn: isoDateSchema.nullable() }),
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        completeMilestone(
          tx,
          params.id,
          params.childId,
          body.completedOn,
          actorOf(session(), meta),
        ),
      );
      return { data: await getProject(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/projects/:id/milestones/:childId/invoice',
    summary: 'Invoice a milestone once (needs sales:post)',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: idChild,
    body: milestoneInvoiceSchema,
    async handler({ deps, body, params, meta, session }) {
      also(session(), P.SALES_POST);
      const invoiceId = await inTransaction(deps.db, (tx) =>
        invoiceMilestone(tx, params.id, params.childId, body, actorOf(session(), meta)),
      );
      return { data: { invoiceId }, status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/projects/:id/team',
    summary: 'Add a team member',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: id,
    body: teamMemberInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        saveTeamMember(tx, params.id, null, body, actorOf(session(), meta)),
      );
      return { data: await getProject(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/projects/:id/team/:childId',
    summary: 'Remove a team member',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: idChild,
    async handler({ deps, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        deleteTeamMember(tx, params.id, params.childId, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/projects/:id/revenue-adjustments',
    summary:
      'Defer or release recognised revenue (accountant-reviewed; needs ledger:journals:post)',
    tags: projectTags,
    access: perm(P.PROJECTS_WRITE),
    params: id,
    body: revenueAdjustmentSchema,
    async handler({ deps, body, params, meta, session }) {
      also(session(), P.JOURNALS_POST);
      await inTransaction(deps.db, (tx) =>
        postRevenueAdjustment(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getProject(deps.db, params.id), status: 201 };
    },
  }),
];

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

export const operationsRoutes: AnyRoute[] = [
  ...projectRoutes,
  ...marketingRoutes,
  ...trainingRoutes,
];
