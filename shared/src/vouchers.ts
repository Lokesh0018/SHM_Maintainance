import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';
import { MONEY_PATTERN } from './money.js';

/**
 * Payment vouchers: a printable record of money paid out ("PV No.", "Sum of Rupees", "Paid To",
 * "On Account of"), shared with the payee as a PDF. They are documents only and post nothing to
 * the ledger.
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

/** Digits only after cleaning; 10-digit Indian numbers get the 91 country code. */
export function normaliseWhatsAppNumber(raw: string): string | null {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return /^\d{11,15}$/.test(digits) ? digits : null;
}

export const voucherInputSchema = z.object({
  voucherDate: isoDateSchema,
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,13}(\.\d{1,2})?$/, { error: 'Enter an amount like 1250.50' })
    .transform((v) => {
      const [whole = '0', frac = ''] = v.split('.');
      return `${whole.replace(/^0+(?=\d)/, '')}.${frac.padEnd(2, '0')}`;
    })
    .refine((v) => MONEY_PATTERN.test(v) && !/^0+\.00$/.test(v), {
      error: 'Amount must be more than zero',
    }),
  paidTo: z.string().trim().min(1, { error: 'Enter who was paid' }).max(160),
  clientId: z
    .uuid()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  whatsappNumber: z
    .string()
    .trim()
    .max(30)
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = normaliseWhatsAppNumber(v);
      if (!n) {
        ctx.addIssue({ code: 'custom', message: 'Enter a mobile number, e.g. 98765 43210' });
        return z.NEVER;
      }
      return n;
    }),
  onAccountOf: z.string().trim().min(1, { error: 'Enter what the payment is for' }).max(500),
  preparedBy: z.string().trim().min(1, { error: 'Enter who prepared the voucher' }).max(120),
  receivedBy: optionalText(120),
});
export type VoucherInput = z.input<typeof voucherInputSchema>;

export const voucherListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
});
export type VoucherListQuery = z.infer<typeof voucherListQuerySchema>;

export interface VoucherDto {
  id: string;
  /** e.g. PV/26-27/00001 */
  voucherNumber: string;
  voucherDate: string;
  amount: string;
  amountInWords: string;
  paidTo: string;
  client: { id: string; name: string } | null;
  /** Digits with country code, e.g. 919876543210. */
  whatsappNumber: string | null;
  onAccountOf: string;
  preparedBy: string;
  receivedBy: string | null;
  /** Unguessable token of the public PDF link sent to the payee. */
  shareToken: string;
  createdAt: string;
  updatedAt: string;
}

// ───────────────────────── Amount in words (Indian system) ─────────────────────────

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const t = TENS[Math.floor(n / 10)] ?? '';
  const o = ONES[n % 10] ?? '';
  return o ? `${t} ${o}` : t;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h] ?? ''} Hundred` : '', rest ? belowHundred(rest) : '']
    .filter(Boolean)
    .join(' ');
}

/** Whole number in words with crore / lakh / thousand grouping (BigInt: up to 13 digits). */
export function integerInWordsIndian(value: bigint): string {
  if (value === 0n) return 'Zero';
  const parts: string[] = [];
  const crore = value / 10_000_000n;
  let rest = Number(value % 10_000_000n);
  if (crore > 0n) parts.push(`${integerInWordsIndian(crore)} Crore`);
  const lakh = Math.floor(rest / 100_000);
  rest %= 100_000;
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  const thousand = Math.floor(rest / 1000);
  rest %= 1000;
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(' ');
}

/** "1250.50" → "Rupees One Thousand Two Hundred Fifty and Fifty Paise Only". */
export function amountInWordsINR(amount: string): string {
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) return '';
  const rupees = BigInt(m[1] ?? '0');
  const paise = Number((m[2] ?? '0').padEnd(2, '0'));
  const rupeeWords = `Rupees ${integerInWordsIndian(rupees)}`;
  if (paise === 0) return `${rupeeWords} Only`;
  if (rupees === 0n) return `${belowHundred(paise)} Paise Only`;
  return `${rupeeWords} and ${belowHundred(paise)} Paise Only`;
}
