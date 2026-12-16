import { z } from 'zod';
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
}
