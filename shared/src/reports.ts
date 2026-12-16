import { z } from 'zod';
import { isoDateSchema } from './dates.js';

export const asOfQuerySchema = z.object({ asOf: isoDateSchema });

export const AGEING_BUCKETS = ['current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus'] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];
export const AGEING_LABELS: Record<AgeingBucket, string> = {
  current: 'Not yet due',
  d1_30: '1–30 days',
  d31_60: '31–60 days',
  d61_90: '61–90 days',
  d90_plus: 'Over 90 days',
};

export type BucketAmounts = Record<AgeingBucket, string> & { total: string };

export interface AgeingDocument {
  id: string;
  number: string;
  date: string;
  dueDate: string;
  daysOverdue: number;
  total: string;
  outstanding: string;
  bucket: AgeingBucket;
}

export interface AgeingParty {
  partyId: string;
  partyName: string;
  buckets: BucketAmounts;
  /** Unapplied advances held for the party (reduce net exposure). */
  advance: string;
  documents: AgeingDocument[];
}

export interface AgeingReportDto {
  kind: 'RECEIVABLES' | 'PAYABLES';
  asOf: string;
  totals: BucketAmounts;
  totalAdvance: string;
  parties: AgeingParty[];
  /** Control account balance from the ledger (must equal totals.total − totalAdvance). */
  ledgerControlBalance: string;
  reconciled: boolean;
}

export interface ProfitLossLine {
  accountId: string;
  code: string;
  name: string;
  amount: string;
}

export interface ProfitLossDto {
  from: string;
  to: string;
  income: ProfitLossLine[];
  expenses: ProfitLossLine[];
  totalIncome: string;
  totalExpenses: string;
  netProfit: string;
  revenueByVertical: { verticalId: string | null; name: string; amount: string }[];
}

export const CASH_CATEGORIES = [
  'CUSTOMER_RECEIPTS',
  'VENDOR_PAYMENTS',
  'TRANSFERS',
  'OPENING_BALANCES',
  'MANUAL_AND_OTHER',
] as const;
export type CashCategory = (typeof CASH_CATEGORIES)[number];
export const CASH_CATEGORY_LABELS: Record<CashCategory, string> = {
  CUSTOMER_RECEIPTS: 'Customer receipts',
  VENDOR_PAYMENTS: 'Vendor payments',
  TRANSFERS: 'Transfers between own accounts',
  OPENING_BALANCES: 'Opening balances',
  MANUAL_AND_OTHER: 'Manual journals and other',
};

export interface CashReportDto {
  from: string;
  to: string;
  openingBalance: string;
  closingBalance: string;
  /** Money in/out excluding transfers between own accounts. */
  totalReceived: string;
  totalPaid: string;
  netMovement: string;
  categories: { category: CashCategory; inflow: string; outflow: string }[];
  accounts: {
    accountId: string;
    code: string;
    name: string;
    opening: string;
    inflow: string;
    outflow: string;
    closing: string;
  }[];
  /** Closing balance equals the sum of cash-account balances in the ledger. */
  reconciled: boolean;
}

export interface MonthlyPoint {
  month: string;
  label: string;
  revenue: string;
  expenses: string;
  cashIn: string;
  cashOut: string;
}

export interface DashboardDto {
  from: string;
  to: string;
  kpis: {
    cashReceived: string;
    cashPaid: string;
    netCashMovement: string;
    cashBalance: string;
    revenue: string;
    expenses: string;
    netProfit: string;
    receivables: string;
    payables: string;
    overdueReceivables: string;
  };
  monthly: MonthlyPoint[];
  revenueByVertical: { name: string; amount: string }[];
  expensesByAccount: { name: string; amount: string }[];
  receivablesAgeing: BucketAmounts;
  payablesAgeing: BucketAmounts;
  recent: {
    entryId: string;
    entryNumber: string;
    entryDate: string;
    description: string;
    amount: string;
    sourceType: string;
  }[];
}
