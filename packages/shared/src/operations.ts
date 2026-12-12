import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';
import { TAX_TYPES, type TaxType } from './documents.js';

/**
 * Phase 6 operational modules: industrial projects, digital marketing and training.
 * Rules (ACCOUNTING_RULES.md §4.7, §4.8): contract values are never posted; revenue is posted only by
 * issued invoices; cost allocations are a management view of posted vendor bills (never a second
 * expense posting); client advertising money is a liability (Client Funds Held), not revenue.
 */

const money = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, { error: 'Enter an amount like 1250.50' });
const positiveMoney = money.refine((v) => Number(v) > 0, { error: 'Must be more than 0' });
const rate = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,4})?$/, { error: 'Enter a rate like 18' })
  .refine((v) => Number(v) <= 100, { error: 'At most 100%' });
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
const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(isoDateSchema.nullable());
const optionalMoney = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .refine((v) => v === null || /^\d{1,13}(\.\d{1,2})?$/.test(v), {
    error: 'Enter an amount like 1250.50',
  });
const endAfterStart = (v: { startDate: string | null; endDate: string | null }) =>
  !v.startDate || !v.endDate || v.endDate >= v.startDate;

export interface SummaryFigures {
  /** Issued (non-void) invoices, including GST. */
  invoiced: string;
  /** Receipts allocated to those invoices. */
  collected: string;
  outstanding: string;
}

// ───────────────────────────── Cost allocations ─────────────────────────────

export const COST_TARGETS = ['PROJECT', 'BATCH', 'MARKETING_CONTRACT'] as const;
export type CostTarget = (typeof COST_TARGETS)[number];

export const COST_CATEGORIES = [
  'HARDWARE',
  'SOFTWARE',
  'INSTALLATION',
  'TRAVEL',
  'LABOUR',
  'SUBCONTRACTOR',
  'TRAINER',
  'MATERIALS',
  'VENUE',
  'AD_AGENCY',
  'OTHER',
] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];
export const COST_CATEGORY_LABELS: Record<CostCategory, string> = {
  HARDWARE: 'Hardware',
  SOFTWARE: 'Software',
  INSTALLATION: 'Installation',
  TRAVEL: 'Travel',
  LABOUR: 'Labour',
  SUBCONTRACTOR: 'Subcontractor',
  TRAINER: 'Trainer',
  MATERIALS: 'Materials',
  VENUE: 'Venue',
  AD_AGENCY: 'Agency / vendor',
  OTHER: 'Other',
};
export const COST_CATEGORIES_FOR: Record<CostTarget, readonly CostCategory[]> = {
  PROJECT: ['HARDWARE', 'SOFTWARE', 'INSTALLATION', 'TRAVEL', 'LABOUR', 'SUBCONTRACTOR', 'OTHER'],
  BATCH: ['TRAINER', 'MATERIALS', 'VENUE', 'TRAVEL', 'OTHER'],
  MARKETING_CONTRACT: ['AD_AGENCY', 'SOFTWARE', 'LABOUR', 'OTHER'],
};

export const costAllocationInputSchema = z.object({
  targetType: z.enum(COST_TARGETS),
  targetId: z.uuid(),
  vendorBillLineId: z.uuid({ error: 'Choose a bill line' }),
  category: z.enum(COST_CATEGORIES),
  amount: positiveMoney,
  notes: text(300),
});
export type CostAllocationInput = z.input<typeof costAllocationInputSchema>;

export interface CostAllocationDto {
  id: string;
  category: CostCategory;
  amount: string;
  notes: string | null;
  bill: { id: string; number: string | null; vendorName: string; date: string };
  lineDescription: string;
  createdAt: string;
}

/** A posted bill line with what is still free to allocate (amounts before GST). */
export interface AllocatableLineDto {
  id: string;
  description: string;
  taxable: string;
  allocated: string;
  available: string;
}

// ───────────────────────────── Industrial projects ─────────────────────────────

export const PROJECT_STATUSES = ['PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const projectTypeInputSchema = z.object({
  name: required('Name', 80),
  isActive: z.boolean().default(true),
});

export const projectInputSchema = z
  .object({
    clientId: z.uuid({ error: 'Choose a client' }),
    typeId: z.uuid({ error: 'Choose a project type' }),
    name: required('Project name', 160),
    scope: text(5000),
    location: text(300),
    contractValue: money,
    estimatedCost: optionalMoney,
    taxType: z.enum(TAX_TYPES),
    taxRate: rate,
    startDate: optionalDate,
    endDate: optionalDate,
    status: z.enum(PROJECT_STATUSES),
    notes: text(2000),
  })
  .refine(endAfterStart, { error: 'End date cannot be before the start date', path: ['endDate'] });
export type ProjectInput = z.input<typeof projectInputSchema>;

export const milestoneInputSchema = z.object({
  name: required('Milestone', 200),
  dueDate: optionalDate,
  /** Before GST. */
  amount: positiveMoney,
});
export const milestoneCompleteSchema = z.object({ completedOn: isoDateSchema });
export const milestoneInvoiceSchema = z.object({
  issueDate: isoDateSchema,
  dueDate: isoDateSchema,
});

export const teamMemberInputSchema = z.object({
  memberName: required('Name', 120),
  role: required('Role', 80),
  allocationPercent: z.coerce.number().int().min(1).max(100),
  fromDate: optionalDate,
  toDate: optionalDate,
});

export const REVENUE_ADJUSTMENT_TYPES = ['DEFER', 'RELEASE'] as const;
export const revenueAdjustmentSchema = z.object({
  type: z.enum(REVENUE_ADJUSTMENT_TYPES),
  date: isoDateSchema,
  amount: positiveMoney,
  reason: z.string().trim().min(5, { error: 'Explain the adjustment' }).max(500),
});

export const projectListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  clientId: z.uuid().optional(),
});

export interface ProjectTypeDto {
  id: string;
  name: string;
  isActive: boolean;
  projectCount: number;
}

/** Contract, invoiced, collected, recognised and cost are separate figures by design. */
export interface ProjectFiguresDto extends SummaryFigures {
  contractValue: string;
  /** Invoiced amount before GST (what revenue posting used). */
  invoicedTaxable: string;
  /** Net amount moved to Deferred Revenue by accountant adjustments. */
  deferred: string;
  /** invoicedTaxable − deferred. */
  recognized: string;
  estimatedCost: string | null;
  actualCost: string;
  margin: string;
  /** margin / recognized, one decimal; null when nothing is recognised. */
  marginPercent: string | null;
  /** contractValue − milestones total (before GST). */
  unscheduled: string;
}

export interface ProjectSummaryDto {
  id: string;
  projectNumber: string;
  name: string;
  client: { id: string; name: string };
  type: { id: string; name: string };
  status: ProjectStatus;
  startDate: string | null;
  endDate: string | null;
  figures: ProjectFiguresDto;
}

export interface MilestoneDto {
  id: string;
  seq: number;
  name: string;
  dueDate: string | null;
  amount: string;
  completedOn: string | null;
  invoice: {
    id: string;
    number: string | null;
    status: string;
    total: string;
    paid: string;
  } | null;
}

export interface TeamMemberDto {
  id: string;
  memberName: string;
  role: string;
  allocationPercent: number;
  fromDate: string | null;
  toDate: string | null;
}

export interface RevenueAdjustmentDto {
  id: string;
  type: (typeof REVENUE_ADJUSTMENT_TYPES)[number];
  date: string;
  amount: string;
  reason: string;
  entryNumber: string;
  createdBy: string | null;
  createdAt: string;
}

export interface ProjectDto extends ProjectSummaryDto {
  scope: string | null;
  location: string | null;
  taxType: TaxType;
  taxRate: string;
  notes: string | null;
  milestones: MilestoneDto[];
  team: TeamMemberDto[];
  costs: CostAllocationDto[];
  costByCategory: { category: CostCategory; amount: string }[];
  adjustments: RevenueAdjustmentDto[];
}

// ───────────────────────────── Digital marketing ─────────────────────────────

export const MARKETING_SERVICES = [
  'SEO',
  'SOCIAL_MEDIA',
  'ADS',
  'CONTENT',
  'BRANDING',
  'LEAD_GENERATION',
] as const;
export type MarketingService = (typeof MARKETING_SERVICES)[number];
export const MARKETING_SERVICE_LABELS: Record<MarketingService, string> = {
  SEO: 'SEO',
  SOCIAL_MEDIA: 'Social media',
  ADS: 'Paid ads',
  CONTENT: 'Content',
  BRANDING: 'Branding',
  LEAD_GENERATION: 'Lead generation',
};
export const FEE_INTERVALS = ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'ANNUAL'] as const;
export const CONTRACT_LIFECYCLE = ['ACTIVE', 'PAUSED', 'ENDED'] as const;

export const marketingContractInputSchema = z
  .object({
    clientId: z.uuid({ error: 'Choose a client' }),
    packageName: required('Package', 120),
    services: z.array(z.enum(MARKETING_SERVICES)).min(1, { error: 'Choose at least one service' }),
    serviceFee: money,
    feeInterval: z.enum(FEE_INTERVALS),
    taxType: z.enum(TAX_TYPES),
    taxRate: rate,
    /** Client's advertising budget for the contract (a plan, not money received). */
    adBudget: money,
    startDate: isoDateSchema,
    endDate: optionalDate,
    renewalDate: optionalDate,
    status: z.enum(CONTRACT_LIFECYCLE),
    notes: text(2000),
  })
  .refine(endAfterStart, { error: 'End date cannot be before the start date', path: ['endDate'] });
export type MarketingContractInput = z.input<typeof marketingContractInputSchema>;

export const CAMPAIGN_PLATFORMS = ['GOOGLE', 'META', 'LINKEDIN', 'YOUTUBE', 'OTHER'] as const;
export const CAMPAIGN_STATUSES = ['PLANNED', 'RUNNING', 'PAUSED', 'ENDED'] as const;
export const campaignInputSchema = z
  .object({
    name: required('Campaign', 160),
    platform: z.enum(CAMPAIGN_PLATFORMS),
    startDate: optionalDate,
    endDate: optionalDate,
    budget: money,
    status: z.enum(CAMPAIGN_STATUSES),
  })
  .refine(endAfterStart, { error: 'End date cannot be before the start date', path: ['endDate'] });

export const feeInvoiceSchema = z.object({
  issueDate: isoDateSchema,
  dueDate: isoDateSchema,
  periodLabel: required('Period', 80),
  /** Before GST; defaults to the contract service fee in the UI. */
  amount: positiveMoney,
});

export const CLIENT_FUND_TYPES = ['DEPOSIT', 'SPEND', 'REFUND'] as const;
export type ClientFundType = (typeof CLIENT_FUND_TYPES)[number];
export const clientFundInputSchema = z.object({
  type: z.enum(CLIENT_FUND_TYPES),
  date: isoDateSchema,
  amount: positiveMoney,
  bankAccountId: z.uuid({ error: 'Choose the bank or cash account' }),
  campaignId: z
    .string()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .pipe(z.uuid().nullable()),
  reference: text(100),
  notes: text(500),
});
export type ClientFundInput = z.input<typeof clientFundInputSchema>;

export const marketingListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(CONTRACT_LIFECYCLE).optional(),
});

export interface ClientFundTxnDto {
  id: string;
  number: string;
  type: ClientFundType;
  date: string;
  amount: string;
  bankAccountName: string;
  campaignName: string | null;
  reference: string | null;
  notes: string | null;
  status: 'POSTED' | 'VOID';
  entryNumber: string;
}

export interface CampaignDto {
  id: string;
  name: string;
  platform: (typeof CAMPAIGN_PLATFORMS)[number];
  startDate: string | null;
  endDate: string | null;
  budget: string;
  spent: string;
  status: (typeof CAMPAIGN_STATUSES)[number];
}

export interface MarketingSummaryDto {
  id: string;
  contractNumber: string;
  client: { id: string; name: string };
  packageName: string;
  services: MarketingService[];
  serviceFee: string;
  feeInterval: (typeof FEE_INTERVALS)[number];
  status: (typeof CONTRACT_LIFECYCLE)[number];
  renewalDate: string | null;
  /** Fee side (company revenue). */
  fees: SummaryFigures;
  /** Client money side (liability, never revenue). */
  funds: { budget: string; deposited: string; spent: string; refunded: string; balance: string };
  agencyCost: string;
}

export interface MarketingDto extends MarketingSummaryDto {
  taxType: TaxType;
  taxRate: string;
  adBudget: string;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  campaigns: CampaignDto[];
  fundTransactions: ClientFundTxnDto[];
  feeInvoices: {
    id: string;
    number: string | null;
    date: string;
    total: string;
    paid: string;
    status: string;
    label: string;
  }[];
  costs: CostAllocationDto[];
}

// ───────────────────────────── Training ─────────────────────────────

export const institutionInputSchema = z.object({
  name: required('Institution', 160),
  contactName: text(120),
  phone: text(30),
  email: z
    .string()
    .trim()
    .max(254)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .pipe(z.email({ error: 'Enter a valid email' }).nullable()),
  city: text(100),
  isActive: z.boolean().default(true),
});

export const courseInputSchema = z.object({
  institutionId: z.uuid({ error: 'Choose an institution' }),
  name: required('Course', 160),
  code: text(30),
  durationHours: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : Number(v)))
    .nullable()
    .pipe(z.number().int().min(1).max(10_000).nullable()),
  fee: money,
  taxType: z.enum(TAX_TYPES),
  taxRate: rate,
  isActive: z.boolean().default(true),
});

export const BATCH_STATUSES = ['PLANNED', 'RUNNING', 'COMPLETED', 'CANCELLED'] as const;
export const batchInputSchema = z
  .object({
    courseId: z.uuid({ error: 'Choose a course' }),
    name: required('Batch', 120),
    startDate: optionalDate,
    endDate: optionalDate,
    trainerName: text(120),
    capacity: z
      .string()
      .trim()
      .transform((v) => (v === '' ? null : Number(v)))
      .nullable()
      .pipe(z.number().int().min(1).max(10_000).nullable()),
    status: z.enum(BATCH_STATUSES),
  })
  .refine(endAfterStart, { error: 'End date cannot be before the start date', path: ['endDate'] });

export const installmentPlanSchema = z.object({
  dueDate: isoDateSchema,
  /** Before GST. */
  amount: positiveMoney,
});

export const enrollmentInputSchema = z.object({
  /** Existing student, or details to create one (a billing client is created with them). */
  studentId: z
    .string()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .pipe(z.uuid().nullable()),
  student: z
    .object({
      name: required('Student name', 120),
      email: z
        .string()
        .trim()
        .max(254)
        .transform((v) => (v === '' ? null : v))
        .nullable()
        .pipe(z.email({ error: 'Enter a valid email' }).nullable()),
      phone: text(30),
    })
    .nullable(),
  enrolledOn: isoDateSchema,
  /** Agreed course fee before GST (after any discount). */
  fee: positiveMoney,
  installments: z
    .array(installmentPlanSchema)
    .min(1, { error: 'Add at least one installment' })
    .max(24),
});
export type EnrollmentInput = z.input<typeof enrollmentInputSchema>;

export const enrollmentStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'COMPLETED', 'DROPPED']),
});

export interface InstitutionDto {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  isActive: boolean;
  courses: CourseDto[];
}

export interface CourseDto {
  id: string;
  institutionId: string;
  name: string;
  code: string | null;
  durationHours: number | null;
  fee: string;
  taxType: TaxType;
  taxRate: string;
  isActive: boolean;
}

export interface BatchFiguresDto extends SummaryFigures {
  enrolled: number;
  /** Agreed fees before GST across active and completed enrollments. */
  feesAgreed: string;
  /** Issued installment invoices before GST (training revenue posted). */
  revenue: string;
  notYetInvoiced: string;
  cost: string;
  margin: string;
}

export interface BatchSummaryDto {
  id: string;
  name: string;
  course: { id: string; name: string };
  institution: { id: string; name: string };
  startDate: string | null;
  endDate: string | null;
  trainerName: string | null;
  capacity: number | null;
  status: (typeof BATCH_STATUSES)[number];
  figures: BatchFiguresDto;
}

export interface InstallmentDto {
  id: string;
  seq: number;
  dueDate: string;
  amount: string;
  invoice: {
    id: string;
    number: string | null;
    status: string;
    total: string;
    paid: string;
  } | null;
}

export interface EnrollmentDto {
  id: string;
  student: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    clientId: string;
  };
  enrolledOn: string;
  fee: string;
  status: 'ACTIVE' | 'COMPLETED' | 'DROPPED';
  installments: InstallmentDto[];
  /** Fee incl. GST, and its invoiced / paid / outstanding / not-yet-invoiced split. */
  totalWithTax: string;
  invoiced: string;
  paid: string;
  outstanding: string;
  notYetInvoiced: string;
}

export interface BatchDto extends BatchSummaryDto {
  taxType: TaxType;
  taxRate: string;
  enrollments: EnrollmentDto[];
  costs: CostAllocationDto[];
}

export const batchListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(BATCH_STATUSES).optional(),
  courseId: z.uuid().optional(),
});
