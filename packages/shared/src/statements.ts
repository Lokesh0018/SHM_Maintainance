import { z } from 'zod';
import { isoDateSchema } from './dates.js';

/**
 * Phase 8 reports (ACCOUNTING_RULES.md §8). Every financial figure is read from posted journal lines,
 * and each report states the check that ties it back to the ledger.
 */

export const monthRangeQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Use YYYY-MM' }),
  to: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: 'Use YYYY-MM' }),
});
export const forecastQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(24).default(12),
});

export interface StatementLine {
  accountId: string;
  code: string;
  name: string;
  amount: string;
}

export interface BalanceSheetDto {
  asOf: string;
  financialYear: string;
  assets: StatementLine[];
  liabilities: StatementLine[];
  equity: StatementLine[];
  totalAssets: string;
  totalLiabilities: string;
  totalEquityAccounts: string;
  /** Income − expenses from the start of the financial year to the as-of date. */
  currentYearEarnings: string;
  /** Income − expenses before this financial year that has not been closed to retained earnings. */
  priorYearsUnclosed: string;
  totalEquity: string;
  totalLiabilitiesAndEquity: string;
  /** Assets = liabilities + equity (must always hold for a balanced ledger). */
  balanced: boolean;
}

export const CASH_FLOW_SECTIONS = ['OPERATING', 'INVESTING', 'FINANCING'] as const;
export type CashFlowSection = (typeof CASH_FLOW_SECTIONS)[number];
export const CASH_FLOW_SECTION_LABELS: Record<CashFlowSection, string> = {
  OPERATING: 'Operating activities',
  INVESTING: 'Investing activities',
  FINANCING: 'Financing activities',
};

export interface CashFlowDto {
  from: string;
  to: string;
  sections: {
    section: CashFlowSection;
    /** Counter-accounts of cash movements; positive = cash in. */
    lines: StatementLine[];
    net: string;
  }[];
  openingCash: string;
  netChange: string;
  closingCash: string;
  /** Opening + net change = closing cash in the ledger. */
  reconciled: boolean;
}

export interface RecurringRevenueDto {
  from: string;
  to: string;
  amc: {
    activeContracts: number;
    /** Contracted monthly value before GST of active contracts (a commitment, not revenue). */
    mrr: string;
    arr: string;
    byMethod: { method: 'MANUAL' | 'RAZORPAY'; contracts: number; mrr: string }[];
    invoicedTaxable: string;
    invoiced: string;
    collected: string;
  };
  marketing: { activeContracts: number; mrr: string; invoicedTaxable: string; collected: string };
  razorpay: {
    capturedCount: number;
    capturedAmount: string;
    failedCharges: number;
    haltedSubscriptions: number;
    subscriptionsByStatus: { status: string; count: number }[];
  };
}

export interface RenewalForecastDto {
  months: number;
  buckets: { month: string; count: number; estimatedCost: string }[];
  items: {
    month: string;
    date: string;
    kind: 'DOMAIN' | 'HOSTING' | 'SSL' | 'SERVER' | 'SOFTWARE' | 'AMC_CONTRACT_END';
    name: string;
    context: string | null;
    estimatedCost: string | null;
    link: string;
  }[];
  totalEstimatedCost: string;
}

export interface SalarySummaryDto {
  from: string;
  to: string;
  months: {
    month: string;
    employees: number;
    expense: string;
    tds: string;
    advanceRecovered: string;
    net: string;
    paid: string;
    outstanding: string;
  }[];
  totals: { expense: string; net: string; paid: string; outstanding: string };
  /** Σ accrued salary expense in the months = salary-accrual postings in the ledger for them. */
  ledgerExpense: string;
  reconciled: boolean;
}

// ───────────────────────────── Email notifications ─────────────────────────────

export const EMAIL_MIN_SEVERITIES = ['INFO', 'WARNING', 'CRITICAL'] as const;
export const emailSettingsSchema = z.object({
  enabled: z.boolean(),
  recipients: z
    .array(z.email({ error: 'Enter a valid email' }))
    .max(10, { error: 'At most 10 recipients' }),
  minSeverity: z.enum(EMAIL_MIN_SEVERITIES),
});
export type EmailSettings = z.infer<typeof emailSettingsSchema>;

export interface EmailOverviewDto {
  settings: EmailSettings;
  smtpConfigured: boolean;
  from: string | null;
  pending: number;
  sent7d: number;
  failed: number;
}

// ───────────────────────────── Background jobs ─────────────────────────────

export interface JobStatusDto {
  name: string;
  label: string;
  description: string;
  canRunNow: boolean;
  lastRun: {
    status: string;
    trigger: string;
    startedAt: string;
    finishedAt: string | null;
    error: string | null;
    summary: unknown;
  } | null;
  lastSuccessAt: string | null;
  failures7d: number;
  runs7d: number;
}

// ───────────────────────────── Bank statement import ─────────────────────────────

/** Parsed rows sent by the browser after the user maps CSV columns (amount signed: + money in). */
export const statementImportSchema = z.object({
  rows: z
    .array(
      z.object({
        txnDate: isoDateSchema,
        description: z.string().trim().min(1).max(255),
        amount: z
          .string()
          .trim()
          .regex(/^-?\d{1,13}(\.\d{1,2})?$/, { error: 'Signed amount like -1200.00' })
          .refine((v) => Number(v) !== 0, { error: 'Cannot be zero' }),
        reference: z
          .string()
          .trim()
          .max(100)
          .transform((v) => (v === '' ? null : v))
          .nullable(),
      }),
    )
    .min(1, { error: 'No rows to import' })
    .max(2000, { error: 'Import at most 2,000 rows at a time' }),
});
export type StatementImportInput = z.input<typeof statementImportSchema>;

export interface StatementImportResultDto {
  imported: number;
  duplicates: number;
  autoMatched: number;
}

export interface MatchSuggestionDto {
  statementLineId: string;
  txnDate: string;
  description: string;
  amount: string;
  candidates: {
    journalLineId: string;
    entryNumber: string;
    entryDate: string;
    description: string;
    amount: string;
  }[];
}

/** One financial invariant from GET /system/integrity. */
export interface IntegrityCheckDto {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}
