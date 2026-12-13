import { z } from 'zod';
import { INTERVAL_MONTHS } from './amc.js';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';
import { billLineSchema, invoiceLineSchema, type TaxType } from './documents.js';
import { Decimal, toMoneyString } from './money.js';

/**
 * Phase 7: sales pipeline (leads, quotations, sales orders), purchase orders, employees and
 * payroll records, and the software subscription register.
 * Rules: leads, quotations, sales orders and purchase orders never post; revenue comes only from
 * issued invoices and expenses only from recorded bills; salary accrual and salary payment are
 * separate postings (ACCOUNTING_RULES.md §4.6).
 */

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();
const required = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, { error: `${label} is required` })
    .max(max);
const money = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, { error: 'Enter an amount like 1250.50' });
const positiveMoney = money.refine((v) => Number(v) > 0, { error: 'Must be more than 0' });
const optionalMoney = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .refine((v) => v === null || /^\d{1,13}(\.\d{1,2})?$/.test(v), {
    error: 'Enter an amount like 1250.50',
  });
const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(isoDateSchema.nullable());
const optionalUuid = z
  .string()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(z.uuid().nullable());
const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(z.email({ error: 'Enter a valid email' }).nullable());

// ───────────────────────────── Leads ─────────────────────────────

export const LEAD_STATUSES = [
  'NEW',
  'CONTACTED',
  'QUALIFIED',
  'QUOTATION',
  'NEGOTIATION',
  'WON',
  'LOST',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  QUOTATION: 'Quotation',
  NEGOTIATION: 'Negotiation',
  WON: 'Won',
  LOST: 'Lost',
};
export const LEAD_SOURCES = [
  'WEBSITE',
  'REFERRAL',
  'SOCIAL',
  'EVENT',
  'COLD_OUTREACH',
  'OTHER',
] as const;
export const ACTIVITY_TYPES = ['CALL', 'EMAIL', 'MEETING', 'WHATSAPP', 'NOTE'] as const;

export const leadInputSchema = z.object({
  title: required('What they need', 160),
  companyName: required('Company or person', 160),
  contactName: text(120),
  email: optionalEmail,
  phone: text(30),
  source: z.enum(LEAD_SOURCES),
  status: z.enum(LEAD_STATUSES),
  verticalId: optionalUuid,
  /** Pipeline estimate only; never revenue. */
  estimatedValue: optionalMoney,
  expectedCloseDate: optionalDate,
  nextFollowUp: optionalDate,
  clientId: optionalUuid,
  lostReason: text(300),
  notes: text(2000),
});
export type LeadInput = z.input<typeof leadInputSchema>;

export const leadActivitySchema = z.object({
  type: z.enum(ACTIVITY_TYPES),
  occurredOn: isoDateSchema,
  summary: required('Summary', 1000),
  nextFollowUp: optionalDate,
});

export const leadListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  /** Only leads with a follow-up due on or before today. */
  due: z.enum(['true', 'false']).optional(),
});

export interface LeadDto {
  id: string;
  leadNumber: string;
  title: string;
  companyName: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  source: (typeof LEAD_SOURCES)[number];
  status: LeadStatus;
  verticalId: string | null;
  estimatedValue: string | null;
  expectedCloseDate: string | null;
  nextFollowUp: string | null;
  client: { id: string; name: string } | null;
  lostReason: string | null;
  notes: string | null;
  createdAt: string;
  activities: {
    id: string;
    type: string;
    occurredOn: string;
    summary: string;
    by: string | null;
  }[];
  quotations: { id: string; number: string; status: QuotationStatus; total: string }[];
}

/** Pipeline is a forecast: these figures are never part of revenue. */
export interface PipelineDto {
  stages: { status: LeadStatus; count: number; estimatedValue: string }[];
  openPipeline: string;
  openQuotations: { count: number; total: string };
  wonThisFy: { count: number; estimatedValue: string };
  followUpsDue: number;
}

// ───────────────────────────── Quotations ─────────────────────────────

export const QUOTATION_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED'] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const quotationInputSchema = z
  .object({
    leadId: optionalUuid,
    clientId: optionalUuid,
    issueDate: isoDateSchema,
    validUntil: isoDateSchema,
    notes: text(2000),
    terms: text(4000),
    lines: z.array(invoiceLineSchema).min(1, { error: 'Add at least one line' }).max(100),
  })
  .refine((v) => v.leadId !== null || v.clientId !== null, {
    error: 'Choose a lead or a client',
    path: ['clientId'],
  })
  .refine((v) => v.validUntil >= v.issueDate, {
    error: 'Valid-until cannot be before the issue date',
    path: ['validUntil'],
  });
export type QuotationInput = z.input<typeof quotationInputSchema>;

export const quotationDecisionSchema = z.object({
  decision: z.enum(['ACCEPTED', 'REJECTED']),
  note: text(500),
  /** Required to accept a quotation made for a lead without a client. */
  clientId: optionalUuid,
});

export interface QuotationLineDto {
  id: string;
  lineNo: number;
  description: string;
  verticalId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxType: TaxType;
  taxRate: string;
  taxable: string;
  tax: string;
  total: string;
}

export interface QuotationRevisionDto {
  id: string;
  revisionNo: number;
  issueDate: string;
  validUntil: string;
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  taxTotal: string;
  total: string;
  notes: string | null;
  terms: string | null;
  lines: QuotationLineDto[];
  createdAt: string;
}

export interface QuotationSummaryDto {
  id: string;
  quotationNumber: string;
  status: QuotationStatus;
  party: { kind: 'client' | 'lead'; id: string; name: string };
  currentRevision: number;
  issueDate: string;
  validUntil: string;
  total: string;
  salesOrderId: string | null;
}

export interface QuotationDto extends QuotationSummaryDto {
  lead: { id: string; number: string; companyName: string } | null;
  client: { id: string; name: string } | null;
  decisionNote: string | null;
  decidedAt: string | null;
  revisions: QuotationRevisionDto[];
}

// ───────────────────────────── Sales orders ─────────────────────────────

export const SALES_ORDER_STATUSES = ['OPEN', 'CLOSED', 'CANCELLED'] as const;
export const salesOrderInputSchema = z.object({
  clientId: z.uuid({ error: 'Choose a client' }),
  orderDate: isoDateSchema,
  customerReference: text(80),
  notes: text(2000),
  lines: z.array(invoiceLineSchema).min(1, { error: 'Add at least one line' }).max(100),
});
export type SalesOrderInput = z.input<typeof salesOrderInputSchema>;

export interface SalesOrderSummaryDto {
  id: string;
  orderNumber: string;
  client: { id: string; name: string };
  orderDate: string;
  status: (typeof SALES_ORDER_STATUSES)[number];
  quotationNumber: string | null;
  /** Order value (incl. GST) is a commitment, not revenue. */
  total: string;
  taxableTotal: string;
  /** Issued (non-void) invoices raised from this order. */
  invoicedTaxable: string;
  invoiced: string;
  collected: string;
  outstanding: string;
  remainingToInvoice: string;
}

export interface SalesOrderDto extends SalesOrderSummaryDto {
  customerReference: string | null;
  notes: string | null;
  quotationId: string | null;
  lines: QuotationLineDto[];
  invoices: { id: string; number: string | null; status: string; total: string; paid: string }[];
}

// ───────────────────────────── Purchase orders ─────────────────────────────

export const PURCHASE_ORDER_STATUSES = ['DRAFT', 'ISSUED', 'CLOSED', 'CANCELLED'] as const;
export const purchaseOrderInputSchema = z.object({
  vendorId: z.uuid({ error: 'Choose a vendor' }),
  orderDate: isoDateSchema,
  expectedDate: optionalDate,
  notes: text(2000),
  lines: z.array(billLineSchema).min(1, { error: 'Add at least one line' }).max(100),
});
export type PurchaseOrderInput = z.input<typeof purchaseOrderInputSchema>;

export interface PurchaseOrderSummaryDto {
  id: string;
  orderNumber: string;
  vendor: { id: string; name: string };
  orderDate: string;
  expectedDate: string | null;
  status: (typeof PURCHASE_ORDER_STATUSES)[number];
  /** Commitment only: not an expense until a bill is recorded. */
  total: string;
  taxableTotal: string;
  billed: string;
  billedTaxable: string;
  paid: string;
  remainingToBill: string;
}

export interface PurchaseOrderDto extends PurchaseOrderSummaryDto {
  notes: string | null;
  lines: (QuotationLineDto & { accountId: string; accountName: string })[];
  bills: { id: string; number: string | null; status: string; total: string; paid: string }[];
}

export const documentStatusQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(20).optional(),
});

// ───────────────────────────── Employees and payroll ─────────────────────────────

export const EMPLOYEE_STATUSES = ['ACTIVE', 'EXITED'] as const;
export const employeeInputSchema = z
  .object({
    name: required('Name', 120),
    designation: required('Designation', 80),
    department: text(80),
    email: optionalEmail,
    phone: text(30),
    joiningDate: isoDateSchema,
    exitDate: optionalDate,
    status: z.enum(EMPLOYEE_STATUSES),
    notes: text(2000),
  })
  .refine((v) => v.exitDate === null || v.exitDate >= v.joiningDate, {
    error: 'Exit date cannot be before the joining date',
    path: ['exitDate'],
  });
export type EmployeeInput = z.input<typeof employeeInputSchema>;

export const salaryStructureSchema = z.object({
  effectiveFrom: isoDateSchema,
  basic: money,
  allowances: money,
  notes: text(300),
});

/** YYYY-MM */
export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Use YYYY-MM' });

export const salaryRecordInputSchema = z.object({
  gross: money,
  incentives: money,
  /** Reduces the expense (e.g. unpaid leave). */
  unpaidLeave: money,
  /** Withheld and owed to the government: Cr TDS Payable. */
  tds: money,
  /** Recovered from the employee's outstanding advances. */
  advanceRecovery: money,
  notes: text(500),
});
export type SalaryRecordInput = z.input<typeof salaryRecordInputSchema>;

export const payrollRunSchema = z.object({ month: monthSchema });

export const salaryPaymentSchema = z.object({
  date: isoDateSchema,
  amount: positiveMoney,
  bankAccountId: z.uuid({ error: 'Choose the bank or cash account' }),
  reference: text(100),
});

export const advanceInputSchema = z.object({
  date: isoDateSchema,
  amount: positiveMoney,
  bankAccountId: z.uuid({ error: 'Choose the bank or cash account' }),
  notes: text(300),
});

export interface SalaryAmounts {
  gross: string;
  incentives: string;
  unpaidLeave: string;
  tds: string;
  advanceRecovery: string;
}

/** Expense = gross + incentives − unpaid leave; net payable = expense − TDS − advance recovery. */
export function salaryFigures(a: SalaryAmounts): { expense: string; net: string } {
  const expense = new Decimal(a.gross).plus(a.incentives).minus(a.unpaidLeave);
  const net = expense.minus(a.tds).minus(a.advanceRecovery);
  return { expense: toMoneyString(expense), net: toMoneyString(net) };
}

export const SALARY_RECORD_STATUSES = ['DRAFT', 'ACCRUED', 'VOID'] as const;

export interface SalaryRecordDto extends SalaryAmounts {
  id: string;
  employee: { id: string; name: string; code: string };
  month: string;
  status: (typeof SALARY_RECORD_STATUSES)[number];
  expense: string;
  net: string;
  paid: string;
  outstanding: string;
  notes: string | null;
  entryNumber: string | null;
  payments: {
    id: string;
    number: string;
    date: string;
    amount: string;
    bankAccountName: string;
    status: 'POSTED' | 'VOID';
  }[];
}

export interface EmployeeSummaryDto {
  id: string;
  code: string;
  name: string;
  designation: string;
  department: string | null;
  status: (typeof EMPLOYEE_STATUSES)[number];
  joiningDate: string;
  monthlyGross: string | null;
  advanceBalance: string;
  salaryPayable: string;
}

export interface EmployeeDto extends EmployeeSummaryDto {
  email: string | null;
  phone: string | null;
  exitDate: string | null;
  notes: string | null;
  structures: {
    id: string;
    effectiveFrom: string;
    basic: string;
    allowances: string;
    gross: string;
    notes: string | null;
  }[];
  salaries: SalaryRecordDto[];
  advances: {
    id: string;
    number: string;
    date: string;
    amount: string;
    bankAccountName: string;
    status: 'POSTED' | 'VOID';
    notes: string | null;
  }[];
  projects: { id: string; name: string; role: string; allocationPercent: number }[];
}

export interface PayrollMonthDto {
  month: string;
  records: SalaryRecordDto[];
  totals: { expense: string; net: string; paid: string; outstanding: string };
  missing: { id: string; name: string }[];
}

// ───────────────────────────── Software subscriptions ─────────────────────────────

export const SOFTWARE_INTERVALS = ['MONTHLY', 'QUARTERLY', 'ANNUAL'] as const;
export const SOFTWARE_STATUSES = ['ACTIVE', 'PAUSED', 'CANCELLED'] as const;
export const PAYMENT_CHANNELS = ['CARD', 'UPI', 'BANK_TRANSFER', 'OTHER'] as const;

export const softwareInputSchema = z
  .object({
    provider: required('Provider', 80),
    product: required('Product', 120),
    plan: text(80),
    accountOwner: text(120),
    amount: positiveMoney,
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, { error: 'Three-letter currency code' }),
    /** Billed amount in INR (what actually leaves the bank); needed for normalisation. */
    amountInr: optionalMoney,
    billingInterval: z.enum(SOFTWARE_INTERVALS),
    startDate: isoDateSchema,
    renewalDate: isoDateSchema,
    paymentMethod: z.enum(PAYMENT_CHANNELS),
    vendorId: optionalUuid,
    verticalId: optionalUuid,
    projectId: optionalUuid,
    autoRenew: z.boolean(),
    status: z.enum(SOFTWARE_STATUSES),
    notes: text(2000),
  })
  .refine((v) => v.currency === 'INR' || v.amountInr !== null, {
    error: 'Enter the INR amount charged so costs can be compared',
    path: ['amountInr'],
  });
export type SoftwareInput = z.input<typeof softwareInputSchema>;

export const softwareRenewSchema = z
  .object({
    renewedOn: isoDateSchema,
    /** Optional: create a draft vendor bill for this renewal (recorded by the user). */
    createBill: z.boolean(),
    vendorBillNumber: text(50),
    expenseAccountId: optionalUuid,
  })
  .refine((v) => !v.createBill || (v.vendorBillNumber !== null && v.expenseAccountId !== null), {
    error: "Enter the vendor's bill number and the expense account",
    path: ['vendorBillNumber'],
  });

export function intervalMonths(interval: (typeof SOFTWARE_INTERVALS)[number]): number {
  return INTERVAL_MONTHS[interval];
}

/** Monthly and annual equivalents in INR (two decimals). */
export function normaliseCost(amountInr: string, interval: (typeof SOFTWARE_INTERVALS)[number]) {
  const monthly = new Decimal(amountInr).dividedBy(intervalMonths(interval));
  return {
    monthly: toMoneyString(monthly.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)),
    annual: toMoneyString(monthly.times(12).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)),
  };
}

export interface SoftwareDto {
  id: string;
  provider: string;
  product: string;
  plan: string | null;
  accountOwner: string | null;
  amount: string;
  currency: string;
  amountInr: string;
  billingInterval: (typeof SOFTWARE_INTERVALS)[number];
  monthlyInr: string;
  annualInr: string;
  startDate: string;
  renewalDate: string;
  daysToRenewal: number;
  paymentMethod: (typeof PAYMENT_CHANNELS)[number];
  vendor: { id: string; name: string } | null;
  verticalId: string | null;
  project: { id: string; name: string } | null;
  autoRenew: boolean;
  status: (typeof SOFTWARE_STATUSES)[number];
  cancelledOn: string | null;
  notes: string | null;
  /** Recorded bills linked to this subscription (actual spend). */
  billed12m: string;
}

export interface SoftwareRegisterDto {
  items: SoftwareDto[];
  totals: { activeCount: number; monthlyInr: string; annualInr: string; billed12m: string };
}
