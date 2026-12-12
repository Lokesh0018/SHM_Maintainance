import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';

export const BANK_ACCOUNT_KINDS = ['BANK', 'CASH'] as const;
export type BankAccountKind = (typeof BANK_ACCOUNT_KINDS)[number];

const amount = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, { error: 'Enter an amount like 1250.50' });
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

export const bankAccountInputSchema = z.object({
  name: z.string().trim().min(1, { error: 'Name is required' }).max(120),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9.-]{0,19}$/, {
      error: 'Use 1–20 letters, digits, dots or dashes',
    }),
  kind: z.enum(BANK_ACCOUNT_KINDS),
  bankName: optional(120),
  /** Only the last 4 digits are stored. */
  accountNumberLast4: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || /^\d{4}$/.test(v), { error: 'Enter the last 4 digits only' }),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), { error: 'Enter a valid IFSC' }),
  openingBalance: amount,
  openingDate: isoDateSchema,
});
export type BankAccountInput = z.input<typeof bankAccountInputSchema>;

export const bankAccountUpdateSchema = bankAccountInputSchema
  .pick({ name: true, bankName: true, accountNumberLast4: true, ifsc: true })
  .extend({ isActive: z.boolean() });

export interface BankAccountDto {
  id: string;
  accountId: string;
  code: string;
  name: string;
  kind: BankAccountKind;
  bankName: string | null;
  accountNumberLast4: string | null;
  ifsc: string | null;
  isActive: boolean;
  /** Ledger balance (posted entries) as of today. */
  balance: string;
  unreconciledCount: number;
}

export const transferInputSchema = z
  .object({
    transferDate: isoDateSchema,
    fromBankAccountId: z.uuid({ error: 'Choose the source account' }),
    toBankAccountId: z.uuid({ error: 'Choose the destination account' }),
    amount: amount.refine((v) => Number(v) > 0, { error: 'Must be more than 0' }),
    reference: optional(100),
    notes: optional(500),
  })
  .refine((v) => v.fromBankAccountId !== v.toBankAccountId, {
    error: 'Choose two different accounts',
    path: ['toBankAccountId'],
  });
export type TransferInput = z.input<typeof transferInputSchema>;

export interface TransferDto {
  id: string;
  transferNumber: string;
  transferDate: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: string;
  reference: string | null;
  notes: string | null;
  status: 'POSTED' | 'VOID';
  journalEntryId: string;
  createdAt: string;
}

// ── Statement lines and reconciliation (foundation; CSV import in Phase 8) ──

export const statementLineInputSchema = z.object({
  txnDate: isoDateSchema,
  description: z.string().trim().min(1, { error: 'Description is required' }).max(255),
  /** Signed: positive = money in (deposit), negative = money out (withdrawal). */
  amount: z
    .string()
    .trim()
    .regex(/^-?\d{1,13}(\.\d{1,2})?$/, { error: 'Enter a signed amount, e.g. -1200.00' })
    .refine((v) => Number(v) !== 0, { error: 'Cannot be zero' }),
  reference: optional(100),
});
export type StatementLineInput = z.input<typeof statementLineInputSchema>;

export const matchSchema = z.object({ journalLineId: z.uuid() });

export interface StatementLineDto {
  id: string;
  txnDate: string;
  description: string;
  amount: string;
  reference: string | null;
  matched: {
    journalLineId: string;
    entryId: string;
    entryNumber: string;
    entryDate: string;
  } | null;
  createdAt: string;
}

export interface LedgerCashLineDto {
  journalLineId: string;
  entryId: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  /** Signed: positive = debit to the bank account (money in). */
  amount: string;
  matchedStatementLineId: string | null;
}

export interface ReconciliationDto {
  bankAccount: { id: string; name: string };
  asOf: string;
  ledgerBalance: string;
  statementTotal: string;
  unmatchedLedger: LedgerCashLineDto[];
  unmatchedStatement: StatementLineDto[];
  matchedCount: number;
}

export const reconciliationQuerySchema = z.object({ asOf: isoDateSchema });
export const statementListQuerySchema = paginationQuerySchema.extend({
  unmatched: z.enum(['true', 'false']).optional(),
});
