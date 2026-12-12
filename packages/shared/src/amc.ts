import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';
import { calculateLine, TAX_TYPES, type TaxType } from './documents.js';
import { Decimal, toMoneyString } from './money.js';

/**
 * AMC (annual maintenance contracts) and Razorpay recurring payments (Spec Part D §4, Part F).
 * Kept apart on purpose: plan (catalogue) · contract (agreement) · subscription (gateway mandate) ·
 * billing cycle (invoice) · payment (receipt). An active subscription is never collected cash.
 */

export const AMC_INTERVALS = ['MONTHLY', 'QUARTERLY', 'ANNUAL'] as const;
export type AmcInterval = (typeof AMC_INTERVALS)[number];
export const AMC_INTERVAL_LABELS: Record<AmcInterval, string> = {
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  ANNUAL: 'Annual',
};
export const INTERVAL_MONTHS: Record<AmcInterval, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  ANNUAL: 12,
};

export const CONTRACT_STATUSES = ['ACTIVE', 'PAUSED', 'CANCELLED', 'EXPIRED'] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const BILLING_METHODS = ['MANUAL', 'RAZORPAY'] as const;
export type BillingMethod = (typeof BILLING_METHODS)[number];

/** Local mirror of the Razorpay subscription states (plus PAUSED, seen in Razorpay webhooks). */
export const SUBSCRIPTION_STATUSES = [
  'CREATED',
  'AUTHENTICATED',
  'ACTIVE',
  'PENDING',
  'HALTED',
  'PAUSED',
  'CANCELLED',
  'COMPLETED',
  'EXPIRED',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];
/** States in which the mandate can no longer charge the customer. */
export const FINAL_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  'CANCELLED',
  'COMPLETED',
  'EXPIRED',
];

// ───────────────────────────── Date helpers ─────────────────────────────

/** Adds calendar months to a YYYY-MM-DD date, clamping to the last day of the target month. */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = total % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${String(ty).padStart(4, '0')}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

export function addDays(isoDate: string, days: number): string {
  const t = new Date(`${isoDate}T00:00:00.000Z`).getTime() + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** The billing period that starts on `start`: [start, start + interval − 1 day]. */
export function cyclePeriod(start: string, interval: AmcInterval): { start: string; end: string } {
  return { start, end: addDays(addMonths(start, INTERVAL_MONTHS[interval]), -1) };
}

/**
 * Number of billing cycles from `firstBilling` up to `endDate` inclusive (a cycle is counted when it
 * starts on or before the end date). Without an end date the contract runs open-ended, which is
 * capped at 10 years of cycles for the gateway mandate.
 */
export function cycleCount(firstBilling: string, endDate: string | null, interval: AmcInterval) {
  const step = INTERVAL_MONTHS[interval];
  if (!endDate) return Math.round(120 / step);
  let count = 0;
  while (addMonths(firstBilling, count * step) <= endDate) count++;
  return Math.max(count, 1);
}

/** A cycle label for invoice lines, e.g. "01 Jan 2027 – 31 Mar 2027". */
export function periodLabel(start: string, end: string): string {
  const f = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00.000Z`));
  return `${f(start)} – ${f(end)}`;
}

// ───────────────────────────── Money helpers ─────────────────────────────

/** The amount charged per cycle (agreed price plus GST), computed with the shared line calculation. */
export function cycleTotal(price: string, taxType: TaxType, taxRate: string): string {
  return calculateLine({ quantity: '1', unitPrice: price, discount: '0', taxType, taxRate }).total;
}

/** Rupees (two-decimal string) to paise (integer). Exact: no floating point. */
export function toPaise(amount: string): number {
  const paise = new Decimal(amount).times(100);
  if (!paise.isInteger()) throw new RangeError('Amount has more than two decimals');
  return paise.toNumber();
}

/** Paise (integer, as Razorpay reports amounts) to a rupee money string. */
export function fromPaise(paise: number): string {
  if (!Number.isSafeInteger(paise)) throw new RangeError('Paise must be an integer');
  return toMoneyString(new Decimal(paise).dividedBy(100));
}

// ───────────────────────────── Schemas ─────────────────────────────

const price = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, { error: 'Enter an amount like 1250.50' })
  .refine((v) => Number(v) > 0, { error: 'Must be more than 0' });
const rate = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,4})?$/, { error: 'Enter a rate like 18' })
  .refine((v) => Number(v) <= 100, { error: 'At most 100%' });
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

export const maintenancePlanInputSchema = z.object({
  name: z.string().trim().min(2, { error: 'Enter a plan name' }).max(120),
  description: optionalText(1000),
  interval: z.enum(AMC_INTERVALS),
  price,
  taxType: z.enum(TAX_TYPES),
  taxRate: rate,
  isActive: z.boolean().default(true),
});
export type MaintenancePlanInput = z.input<typeof maintenancePlanInputSchema>;

/** Forms send '' for "none"; the API stores null. */
const optionalUuid = z
  .string()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(z.uuid().nullable());
const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(isoDateSchema.nullable());

const contractFields = {
  clientId: z.uuid({ error: 'Choose a client' }),
  websiteId: optionalUuid,
  planId: z.uuid({ error: 'Choose a plan' }),
  description: z.string().trim().min(2, { error: 'Describe the service' }).max(300),
  interval: z.enum(AMC_INTERVALS),
  agreedPrice: price,
  taxType: z.enum(TAX_TYPES),
  taxRate: rate,
  startDate: isoDateSchema,
  endDate: optionalDate,
  autoRenew: z.boolean(),
  billingMethod: z.enum(BILLING_METHODS),
  notes: optionalText(2000),
};
const endAfterStart = (v: { startDate: string; endDate: string | null }) =>
  v.endDate === null || v.endDate >= v.startDate;

export const contractInputSchema = z
  .object(contractFields)
  .refine(endAfterStart, { error: 'End date cannot be before the start date', path: ['endDate'] });
export type ContractInput = z.input<typeof contractInputSchema>;

export const contractStatusChangeSchema = z.object({
  status: z.enum(['ACTIVE', 'PAUSED', 'CANCELLED']),
  reason: z.string().trim().min(3, { error: 'Give a short reason' }).max(500),
});

export const contractListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(CONTRACT_STATUSES).optional(),
  clientId: z.uuid().optional(),
});
export type ContractListQuery = z.infer<typeof contractListQuerySchema>;

export const subscriptionCancelSchema = z.object({
  atCycleEnd: z.boolean().default(false),
  reason: z.string().trim().min(3, { error: 'Give a short reason' }).max(500),
});

// ───────────────────────────── DTOs ─────────────────────────────

export interface MaintenancePlanDto {
  id: string;
  name: string;
  description: string | null;
  interval: AmcInterval;
  price: string;
  taxType: TaxType;
  taxRate: string;
  /** Price plus GST per cycle. */
  cycleTotal: string;
  isActive: boolean;
  contractCount: number;
}

export interface SubscriptionDto {
  id: string;
  mode: 'test' | 'live';
  providerSubscriptionId: string;
  status: SubscriptionStatus;
  statusAt: string;
  /** Hosted Razorpay page where the customer authorises the mandate. */
  authLink: string | null;
  totalCount: number;
  paidCount: number;
  remainingCount: number | null;
  currentStart: string | null;
  currentEnd: string | null;
  chargeAt: string | null;
  failedPaymentCount: number;
  lastFailureReason: string | null;
  cycleAmount: string;
  createdAt: string;
}

export interface BillingCycleDto {
  id: string;
  cycleNo: number;
  periodStart: string;
  periodEnd: string;
  source: 'MANUAL' | 'RAZORPAY';
  invoiceId: string;
  invoiceNumber: string | null;
  invoiceStatus: string;
  total: string;
  amountPaid: string;
  providerPaymentId: string | null;
  createdAt: string;
}

export interface ContractEventDto {
  id: string;
  type: string;
  detail: string;
  source: 'USER' | 'RAZORPAY' | 'SYSTEM';
  actor: string | null;
  createdAt: string;
}

export interface ContractSummaryDto {
  id: string;
  contractNumber: string;
  client: { id: string; name: string };
  website: { id: string; name: string } | null;
  plan: { id: string; name: string };
  description: string;
  interval: AmcInterval;
  agreedPrice: string;
  cycleTotal: string;
  billingMethod: BillingMethod;
  status: ContractStatus;
  startDate: string;
  endDate: string | null;
  nextBillingDate: string | null;
  subscriptionStatus: SubscriptionStatus | null;
}

export interface ContractDto extends ContractSummaryDto {
  taxType: TaxType;
  taxRate: string;
  autoRenew: boolean;
  notes: string | null;
  /** Invoiced, collected and outstanding from the contract's billing-cycle invoices (not the mandate). */
  invoiced: string;
  collected: string;
  outstanding: string;
  subscription: SubscriptionDto | null;
  pastSubscriptions: SubscriptionDto[];
  cycles: BillingCycleDto[];
  events: ContractEventDto[];
  canBillNextCycle: boolean;
}

// ───────────────────────────── Razorpay operations ─────────────────────────────

export const GATEWAY_EVENT_STATUSES = [
  'PENDING',
  'PROCESSED',
  'IGNORED',
  'FAILED',
  'DEAD',
] as const;
export type GatewayEventStatus = (typeof GATEWAY_EVENT_STATUSES)[number];

export interface GatewayEventDto {
  id: string;
  eventId: string;
  eventType: string;
  status: GatewayEventStatus;
  attempts: number;
  result: string | null;
  lastError: string | null;
  providerCreatedAt: string;
  receivedAt: string;
  processedAt: string | null;
  nextAttemptAt: string | null;
}

export const gatewayEventQuerySchema = paginationQuerySchema.extend({
  status: z.enum(GATEWAY_EVENT_STATUSES).optional(),
});

export const SETTLEMENT_STATUSES = ['POSTED', 'NEEDS_REVIEW'] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export interface SettlementItemDto {
  entityId: string;
  type: string;
  amount: string;
  fee: string;
  tax: string;
  credit: string;
  debit: string;
  matchStatus: string;
  matchNote: string | null;
}

export interface SettlementDto {
  id: string;
  providerSettlementId: string;
  utr: string | null;
  settledOn: string;
  gross: string;
  fees: string;
  tax: string;
  debits: string;
  net: string;
  status: SettlementStatus;
  problems: string[];
  entryNumber: string | null;
  items: SettlementItemDto[];
}

export const FEE_TAX_TREATMENTS = ['EXPENSE', 'INPUT_IGST'] as const;
export type FeeTaxTreatment = (typeof FEE_TAX_TREATMENTS)[number];

export const gatewaySettingsSchema = z.object({
  settlementBankAccountId: z.uuid().nullable(),
  feeTaxTreatment: z.enum(FEE_TAX_TREATMENTS),
});
export type GatewaySettingsInput = z.input<typeof gatewaySettingsSchema>;

export interface GatewayOverviewDto {
  configured: boolean;
  mode: 'test' | 'live';
  webhookConfigured: boolean;
  keyIdHint: string | null;
  settings: { settlementBankAccountId: string | null; feeTaxTreatment: FeeTaxTreatment };
  bankAccounts: { id: string; name: string }[];
  /** Ledger balance of Razorpay Clearing. */
  clearingBalance: string;
  /** Captured payments recorded here and not yet in a posted settlement. */
  capturedUnsettled: string;
  /** clearingBalance − capturedUnsettled. Anything other than zero needs investigating. */
  clearingDifference: string;
  eventCounts: Record<GatewayEventStatus, number>;
  settlementsNeedingReview: number;
  lastSettlementFetch: string | null;
}

export const settlementFetchSchema = z.object({ date: isoDateSchema });
