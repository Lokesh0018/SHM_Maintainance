import { z } from 'zod';
import { isoDateSchema } from './dates.js';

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

// ───────────────────────────── Journals ─────────────────────────────

export const JOURNAL_STATUSES = ['DRAFT', 'POSTED', 'REVERSED'] as const;
export type JournalStatus = (typeof JOURNAL_STATUSES)[number];

// ───────────────────────────── Periods ─────────────────────────────

export const PERIOD_STATUSES = ['OPEN', 'CLOSED'] as const;
export type PeriodStatus = (typeof PERIOD_STATUSES)[number];

// ───────────────────────────── Reports ─────────────────────────────

export const dateRangeQuerySchema = z
  .object({ from: isoDateSchema, to: isoDateSchema })
  .refine((v) => v.from <= v.to, { error: '"From" must be on or before "to"', path: ['to'] });
