import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';
import { moneyInputSchema } from './money.js';

// ───────────────────────────── Accounts ─────────────────────────────

export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** Debit-normal types: balance = debits − credits. Others are credit-normal. */
export const DEBIT_NORMAL_TYPES: readonly AccountType[] = ['ASSET', 'EXPENSE'];

export const CASH_FLOW_CATEGORIES = ['CASH', 'OPERATING', 'INVESTING', 'FINANCING'] as const;
export type CashFlowCategory = (typeof CASH_FLOW_CATEGORIES)[number];

/**
 * Account roles: posting rules reference roles, never account codes (ACCOUNTING_RULES.md §1.6).
 * Each role maps to exactly one configurable account.
 */
export const ACCOUNT_ROLES = [
  'ACCOUNTS_RECEIVABLE',
  'ACCOUNTS_PAYABLE',
  'CUSTOMER_ADVANCES',
  'VENDOR_ADVANCES',
  'EMPLOYEE_ADVANCES',
  'PREPAID_EXPENSES',
  'FIXED_ASSETS',
  'ACCUMULATED_DEPRECIATION',
  'GST_OUTPUT_CGST',
  'GST_OUTPUT_SGST',
  'GST_OUTPUT_IGST',
  'GST_INPUT_CGST',
  'GST_INPUT_SGST',
  'GST_INPUT_IGST',
  'TDS_RECEIVABLE',
  'TDS_PAYABLE',
  'RAZORPAY_CLEARING',
  'CLIENT_FUNDS_HELD',
  'SALARY_PAYABLE',
  'DEFERRED_REVENUE',
  'OWNER_CAPITAL',
  'OWNER_DRAWINGS',
  'OPENING_BALANCE_EQUITY',
  'RETAINED_EARNINGS',
  'OTHER_INCOME',
  'SALARY_EXPENSE',
  'GATEWAY_FEES',
  'BANK_CHARGES',
  'DEPRECIATION_EXPENSE',
  'ROUNDING',
] as const;
export type AccountRole = (typeof ACCOUNT_ROLES)[number];

export const BUSINESS_VERTICALS = [
  'WEBSITE',
  'AMC',
  'INDUSTRIAL',
  'MARKETING',
  'TRAINING',
  'OTHER',
] as const;
export type BusinessVerticalKey = (typeof BUSINESS_VERTICALS)[number];

export interface AccountDto {
  id: string;
  code: string;
  name: string;
  accountType: AccountType;
  parentId: string | null;
  isGroup: boolean;
  isSystem: boolean;
  isActive: boolean;
  isCashAccount: boolean;
  cashFlowCategory: CashFlowCategory;
  description: string | null;
  roles: AccountRole[];
  /** True once any journal line references the account (type and group flag become fixed). */
  hasPostings: boolean;
}

const accountCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9.-]{0,19}$/, { error: 'Use 1–20 letters, digits, dots or dashes' });

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

export const createAccountSchema = z.object({
  code: accountCode,
  name: z.string().trim().min(1, { error: 'Name is required' }).max(120),
  accountType: z.enum(ACCOUNT_TYPES),
  parentId: z.uuid().nullable(),
  isGroup: z.boolean(),
  isCashAccount: z.boolean(),
  cashFlowCategory: z.enum(CASH_FLOW_CATEGORIES),
  description: nullableText(255),
});
export type CreateAccountInput = z.input<typeof createAccountSchema>;

export const updateAccountSchema = createAccountSchema.extend({ isActive: z.boolean() });
export type UpdateAccountInput = z.input<typeof updateAccountSchema>;

// ───────────────────────────── Journals ─────────────────────────────

export const JOURNAL_STATUSES = ['DRAFT', 'POSTED', 'REVERSED'] as const;
export type JournalStatus = (typeof JOURNAL_STATUSES)[number];

export const journalLineInputSchema = z.object({
  accountId: z.uuid({ error: 'Choose an account' }),
  debit: moneyInputSchema,
  credit: moneyInputSchema,
  description: nullableText(255),
});
export type JournalLineInput = z.input<typeof journalLineInputSchema>;

export const journalDraftSchema = z.object({
  entryDate: isoDateSchema,
  description: z.string().trim().min(1, { error: 'Description is required' }).max(255),
  lines: z
    .array(journalLineInputSchema)
    .min(2, { error: 'A journal needs at least two lines' })
    .max(200),
});
export type JournalDraftInput = z.input<typeof journalDraftSchema>;

export const reverseJournalSchema = z.object({
  reversalDate: isoDateSchema,
  reason: z.string().trim().min(3, { error: 'Give a reason for the reversal' }).max(255),
});
export type ReverseJournalInput = z.input<typeof reverseJournalSchema>;

export const journalListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(JOURNAL_STATUSES).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: z.string().trim().max(100).optional(),
  sourceType: z.string().trim().max(50).optional(),
});
export type JournalListQuery = z.infer<typeof journalListQuerySchema>;

export interface JournalLineDto {
  id: string;
  lineNo: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: string;
  credit: string;
  description: string | null;
}

export interface JournalEntrySummaryDto {
  id: string;
  entryNumber: string | null;
  entryDate: string;
  description: string;
  status: JournalStatus;
  sourceType: string;
  sourceId: string;
  postingEvent: string;
  totalDebit: string;
  reversalOfId: string | null;
  reversedById: string | null;
  createdAt: string;
  postedAt: string | null;
}

export interface JournalEntryDto extends JournalEntrySummaryDto {
  lines: JournalLineDto[];
  createdBy: { id: string; name: string } | null;
  postedBy: { id: string; name: string } | null;
  reversalOf: { id: string; entryNumber: string | null } | null;
  reversedBy: { id: string; entryNumber: string | null } | null;
}

// ───────────────────────────── Periods ─────────────────────────────

export const PERIOD_STATUSES = ['OPEN', 'CLOSED'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];

export interface AccountingPeriodDto {
  id: string;
  fiscalYear: string;
  name: string;
  startDate: string;
  endDate: string;
  status: PeriodStatus;
  closedAt: string | null;
}

export const periodActionSchema = z.object({
  reason: z.string().trim().min(3, { error: 'Give a reason' }).max(255),
});

export const periodListQuerySchema = z.object({
  fiscalYear: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
});

// ───────────────────────────── Reports ─────────────────────────────

export const dateRangeQuerySchema = z
  .object({ from: isoDateSchema, to: isoDateSchema })
  .refine((v) => v.from <= v.to, { error: '"From" must be on or before "to"', path: ['to'] });

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  accountType: AccountType;
  /** Signed debit-minus-credit balance before `from`. */
  openingBalance: string;
  periodDebit: string;
  periodCredit: string;
  /** Closing balance split into a debit or credit column (one of them is "0.00"). */
  closingDebit: string;
  closingCredit: string;
}

export interface TrialBalanceDto {
  from: string;
  to: string;
  rows: TrialBalanceRow[];
  totals: {
    periodDebit: string;
    periodCredit: string;
    closingDebit: string;
    closingCredit: string;
  };
  balanced: boolean;
}

export const generalLedgerQuerySchema = dateRangeQuerySchema.and(z.object({ accountId: z.uuid() }));

export interface GeneralLedgerLine {
  lineId: string;
  entryId: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  lineDescription: string | null;
  debit: string;
  credit: string;
  /** Running balance in the account's normal direction. */
  balance: string;
}

export interface GeneralLedgerDto {
  account: { id: string; code: string; name: string; accountType: AccountType };
  from: string;
  to: string;
  openingBalance: string;
  closingBalance: string;
  totalDebit: string;
  totalCredit: string;
  lines: GeneralLedgerLine[];
  /** True when the range had more lines than returned (narrow the range). */
  truncated: boolean;
}
