import { z } from 'zod';

/**
 * Phase 8 reports (ACCOUNTING_RULES.md §8). Every financial figure is read from posted journal lines,
 * and each report states the check that ties it back to the ledger.
 */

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

/** One financial invariant checked by the daily integrity job. */
export interface IntegrityCheckDto {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}
