import {
  PERMISSIONS,
  advanceInputSchema,
  documentStatusQuerySchema,
  employeeInputSchema,
  isoDateSchema,
  leadActivitySchema,
  leadInputSchema,
  leadListQuerySchema,
  monthSchema,
  payrollRunSchema,
  purchaseOrderInputSchema,
  quotationDecisionSchema,
  quotationInputSchema,
  salaryPaymentSchema,
  salaryRecordInputSchema,
  salaryStructureSchema,
  salesOrderInputSchema,
  softwareInputSchema,
  softwareRenewSchema,
  voidSchema,
  type Permission,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute, type RequestMeta } from '../http/route.js';
import { Errors } from '../lib/errors.js';
import { inTransaction } from '../lib/transactions.js';
import type { AuthContext } from '../types/express.js';
import {
  addActivity,
  convertLead,
  createQuotation,
  createSalesOrder,
  decideQuotation,
  getLead,
  getQuotation,
  getSalesOrder,
  invoiceFromOrder,
  listLeads,
  listQuotations,
  listSalesOrders,
  orderFromQuotation,
  pipeline,
  reviseQuotation,
  saveLead,
  sendQuotation,
  setOrderStatus,
} from './crm/crm.service.js';
import {
  accrueSalary,
  addSalaryStructure,
  deleteSalaryDraft,
  getEmployee,
  listEmployees,
  payAdvance,
  paySalary,
  payrollMonth,
  payrollReconciliation,
  runPayroll,
  saveEmployee,
  updateSalaryDraft,
  voidAdvance,
  voidSalary,
  voidSalaryPayment,
} from './hr/hr.service.js';
import {
  billFromOrder,
  getPurchaseOrder,
  listPurchaseOrders,
  savePurchaseOrder,
  setPurchaseOrderStatus,
} from './purchasing/purchase-orders.service.js';
import { renewSoftware, saveSoftware, softwareRegister } from './software/software.service.js';

const P = PERMISSIONS;
const id = z.object({ id: z.uuid() });
const perm = (permission: Permission) => ({ kind: 'permission', permission }) as const;
const actorOf = (auth: AuthContext, meta: RequestMeta) => ({ userId: auth.user.id, meta });
function also(auth: AuthContext, permission: Permission): void {
  if (!auth.user.permissions.includes(permission))
    throw Errors.forbidden(`This also needs the ${permission} permission.`);
}

// ── Sales pipeline ──────────────────────────────────────────────────────────
const crm = ['Sales pipeline'];
const crmRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/crm/pipeline',
    summary: 'Pipeline forecast by stage (never revenue)',
    tags: crm,
    access: perm(P.CRM_READ),
    async handler({ deps }) {
      return { data: await pipeline(deps.db) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/crm/leads',
    summary: 'Leads (due=true: follow-ups due)',
    tags: crm,
    access: perm(P.CRM_READ),
    query: leadListQuerySchema,
    async handler({ deps, query }) {
      return listLeads(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/crm/leads/:id',
    summary: 'Lead with follow-ups and quotations',
    tags: crm,
    access: perm(P.CRM_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getLead(deps.db, params.id) };
    },
  }),
  ...(['post', 'put'] as const).map((method) =>
    defineRoute({
      method,
      path: method === 'post' ? '/crm/leads' : '/crm/leads/:id',
      summary: method === 'post' ? 'Create a lead' : 'Update a lead',
      tags: crm,
      access: perm(P.CRM_WRITE),
      params: method === 'post' ? z.object({}) : id,
      body: leadInputSchema,
      async handler({ deps, body, params, meta, session }) {
        const target = 'id' in params ? (params.id as string) : null;
        const leadId = await inTransaction(deps.db, (tx) =>
          saveLead(tx, target, body, actorOf(session(), meta)),
        );
        return { data: await getLead(deps.db, leadId), status: method === 'post' ? 201 : 200 };
      },
    }),
  ),
  defineRoute({
    method: 'post',
    path: '/crm/leads/:id/activities',
    summary: 'Log a follow-up and set the next one',
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    body: leadActivitySchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        addActivity(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getLead(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/leads/:id/convert',
    summary: 'Create a client from the lead (needs clients:write)',
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    async handler({ deps, params, meta, session }) {
      also(session(), P.CLIENTS_WRITE);
      await inTransaction(deps.db, (tx) => convertLead(tx, params.id, actorOf(session(), meta)));
      return { data: await getLead(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/crm/quotations',
    summary: 'Quotations',
    tags: crm,
    access: perm(P.CRM_READ),
    query: documentStatusQuerySchema,
    async handler({ deps, query }) {
      return listQuotations(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/crm/quotations/:id',
    summary: 'Quotation with all revisions',
    tags: crm,
    access: perm(P.CRM_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getQuotation(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/quotations',
    summary: 'Create a quotation (revision 1)',
    tags: crm,
    access: perm(P.CRM_WRITE),
    body: quotationInputSchema,
    async handler({ deps, body, meta, session }) {
      const qid = await inTransaction(deps.db, (tx) =>
        createQuotation(tx, body, actorOf(session(), meta)),
      );
      return { data: await getQuotation(deps.db, qid), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/crm/quotations/:id',
    summary: 'Edit a draft, or create a new revision of a sent quotation',
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    body: quotationInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        reviseQuotation(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getQuotation(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/quotations/:id/send',
    summary: 'Mark the current revision as sent',
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    async handler({ deps, params, meta, session }) {
      await inTransaction(deps.db, (tx) => sendQuotation(tx, params.id, actorOf(session(), meta)));
      return { data: await getQuotation(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/quotations/:id/decision',
    summary: "Record the client's acceptance or rejection",
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    body: quotationDecisionSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        decideQuotation(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getQuotation(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/quotations/:id/sales-order',
    summary: 'Create the sales order from an accepted quotation',
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    body: z.object({
      orderDate: isoDateSchema,
      customerReference: z
        .string()
        .trim()
        .max(80)
        .transform((v) => (v === '' ? null : v))
        .nullable(),
    }),
    async handler({ deps, body, params, meta, session }) {
      const oid = await inTransaction(deps.db, (tx) =>
        orderFromQuotation(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getSalesOrder(deps.db, oid), status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/crm/sales-orders',
    summary: 'Sales orders with invoiced, collected and remaining amounts',
    tags: crm,
    access: perm(P.CRM_READ),
    query: documentStatusQuerySchema,
    async handler({ deps, query }) {
      return listSalesOrders(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/crm/sales-orders/:id',
    summary: 'Sales order with lines and invoices',
    tags: crm,
    access: perm(P.CRM_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getSalesOrder(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/sales-orders',
    summary: 'Create a sales order directly',
    tags: crm,
    access: perm(P.CRM_WRITE),
    body: salesOrderInputSchema,
    async handler({ deps, body, meta, session }) {
      const oid = await inTransaction(deps.db, (tx) =>
        createSalesOrder(tx, body, actorOf(session(), meta)),
      );
      return { data: await getSalesOrder(deps.db, oid), status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/sales-orders/:id/invoice',
    summary: 'Create a draft invoice from the order (needs sales:write)',
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    body: z.object({ issueDate: isoDateSchema, dueDate: isoDateSchema }),
    async handler({ deps, body, params, meta, session }) {
      also(session(), P.SALES_WRITE);
      const invoiceId = await inTransaction(deps.db, (tx) =>
        invoiceFromOrder(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: { invoiceId }, status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/crm/sales-orders/:id/status',
    summary: 'Close, reopen or cancel an order',
    tags: crm,
    access: perm(P.CRM_WRITE),
    params: id,
    body: z.object({ status: z.enum(['OPEN', 'CLOSED', 'CANCELLED']) }),
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        setOrderStatus(tx, params.id, body.status, actorOf(session(), meta)),
      );
      return { data: await getSalesOrder(deps.db, params.id) };
    },
  }),
];

// ── Purchase orders ─────────────────────────────────────────────────────────
const po = ['Purchase orders'];
const poRoutes: AnyRoute[] = [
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

// ── Employees and payroll ───────────────────────────────────────────────────
const hr = ['Employees and payroll'];
const hrRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/hr/employees',
    summary: 'Employees with monthly gross, advance balance and salary payable',
    tags: hr,
    access: perm(P.HR_READ),
    query: z.object({ status: z.enum(['ACTIVE', 'EXITED']).optional() }),
    async handler({ deps, query }) {
      return { data: await listEmployees(deps.db, query.status) };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/hr/employees/:id',
    summary: 'Employee with structures, salaries, advances and projects',
    tags: hr,
    access: perm(P.HR_READ),
    params: id,
    async handler({ deps, params }) {
      return { data: await getEmployee(deps.db, params.id) };
    },
  }),
  ...(['post', 'put'] as const).map((method) =>
    defineRoute({
      method,
      path: method === 'post' ? '/hr/employees' : '/hr/employees/:id',
      summary: method === 'post' ? 'Add an employee' : 'Update an employee',
      tags: hr,
      access: perm(P.HR_WRITE),
      params: method === 'post' ? z.object({}) : id,
      body: employeeInputSchema,
      async handler({ deps, body, params, meta, session }) {
        const target = 'id' in params ? (params.id as string) : null;
        const eid = await inTransaction(deps.db, (tx) =>
          saveEmployee(tx, target, body, actorOf(session(), meta)),
        );
        return { data: await getEmployee(deps.db, eid), status: method === 'post' ? 201 : 200 };
      },
    }),
  ),
  defineRoute({
    method: 'post',
    path: '/hr/employees/:id/structures',
    summary: 'Add a salary structure effective from a date',
    tags: hr,
    access: perm(P.HR_WRITE),
    params: id,
    body: salaryStructureSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        addSalaryStructure(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getEmployee(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/hr/employees/:id/advances',
    summary: 'Pay a salary advance (needs hr:payroll:post)',
    tags: hr,
    access: perm(P.PAYROLL_POST),
    params: id,
    body: advanceInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        payAdvance(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: await getEmployee(deps.db, params.id), status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/hr/advances/:id/void',
    summary: 'Void an advance (exact reversal)',
    tags: hr,
    access: perm(P.PAYROLL_POST),
    params: id,
    body: voidSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        voidAdvance(tx, params.id, body, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/hr/payroll',
    summary: 'Salary records for a month with totals and employees not yet prepared',
    tags: hr,
    access: perm(P.HR_READ),
    query: z.object({ month: monthSchema }),
    async handler({ deps, query }) {
      return { data: await payrollMonth(deps.db, query.month) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/hr/payroll/prepare',
    summary: 'Create draft salary records from salary structures',
    tags: hr,
    access: perm(P.HR_WRITE),
    body: payrollRunSchema,
    async handler({ deps, body, meta, session }) {
      const result = await inTransaction(deps.db, (tx) =>
        runPayroll(tx, body.month, actorOf(session(), meta)),
      );
      return { data: result };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/hr/payroll/reconciliation',
    summary: 'Salary Payable and Employee Advances: ledger vs payroll records',
    tags: hr,
    access: perm(P.HR_READ),
    async handler({ deps }) {
      return { data: await payrollReconciliation(deps.db) };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/hr/salaries/:id',
    summary: 'Edit a draft salary record',
    tags: hr,
    access: perm(P.HR_WRITE),
    params: id,
    body: salaryRecordInputSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        updateSalaryDraft(tx, params.id, body, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/hr/salaries/:id',
    summary: 'Delete a draft salary record',
    tags: hr,
    access: perm(P.HR_WRITE),
    params: id,
    async handler({ deps, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        deleteSalaryDraft(tx, params.id, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/hr/salaries/:id/accrue',
    summary: 'Accrue the salary (expense and payable; no money moves)',
    tags: hr,
    access: perm(P.PAYROLL_POST),
    params: id,
    async handler({ deps, params, meta, session }) {
      await inTransaction(deps.db, (tx) => accrueSalary(tx, params.id, actorOf(session(), meta)));
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/hr/salaries/:id/void',
    summary: 'Void an accrued salary with no payments',
    tags: hr,
    access: perm(P.PAYROLL_POST),
    params: id,
    body: voidSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        voidSalary(tx, params.id, body, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/hr/salaries/:id/payments',
    summary: 'Pay accrued salary (Dr Salary Payable · Cr bank)',
    tags: hr,
    access: perm(P.PAYROLL_POST),
    params: id,
    body: salaryPaymentSchema,
    async handler({ deps, body, params, meta, session }) {
      const paymentId = await inTransaction(deps.db, (tx) =>
        paySalary(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: { id: paymentId }, status: 201 };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/hr/salary-payments/:id/void',
    summary: 'Void a salary payment (exact reversal)',
    tags: hr,
    access: perm(P.PAYROLL_POST),
    params: id,
    body: voidSchema,
    async handler({ deps, body, params, meta, session }) {
      await inTransaction(deps.db, (tx) =>
        voidSalaryPayment(tx, params.id, body, actorOf(session(), meta)),
      );
      return { noContent: true };
    },
  }),
];

// ── Software subscriptions ──────────────────────────────────────────────────
const sw = ['Software subscriptions'];
const softwareRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/software-subscriptions',
    summary: 'Register with monthly/annual INR equivalents and billed spend',
    tags: sw,
    access: perm(P.SOFTWARE_READ),
    async handler({ deps }) {
      return { data: await softwareRegister(deps.db) };
    },
  }),
  ...(['post', 'put'] as const).map((method) =>
    defineRoute({
      method,
      path: method === 'post' ? '/software-subscriptions' : '/software-subscriptions/:id',
      summary:
        method === 'post' ? 'Add a software subscription' : 'Update or cancel a subscription',
      tags: sw,
      access: perm(P.SOFTWARE_WRITE),
      params: method === 'post' ? z.object({}) : id,
      body: softwareInputSchema,
      async handler({ deps, body, params, meta, session }) {
        const target = 'id' in params ? (params.id as string) : null;
        const sid = await inTransaction(deps.db, (tx) =>
          saveSoftware(tx, target, body, actorOf(session(), meta)),
        );
        return { data: { id: sid }, status: method === 'post' ? 201 : 200 };
      },
    }),
  ),
  defineRoute({
    method: 'post',
    path: '/software-subscriptions/:id/renew',
    summary: 'Record a renewal; optionally create a draft bill (needs purchases:write)',
    tags: sw,
    access: perm(P.SOFTWARE_WRITE),
    params: id,
    body: softwareRenewSchema,
    async handler({ deps, body, params, meta, session }) {
      if (body.createBill) also(session(), P.PURCHASES_WRITE);
      const result = await inTransaction(deps.db, (tx) =>
        renewSoftware(tx, params.id, body, actorOf(session(), meta)),
      );
      return { data: result };
    },
  }),
];

export const resourceRoutes: AnyRoute[] = [
  ...crmRoutes,
  ...poRoutes,
  ...hrRoutes,
  ...softwareRoutes,
];
